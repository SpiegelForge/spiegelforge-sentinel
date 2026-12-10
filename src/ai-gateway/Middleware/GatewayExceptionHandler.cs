using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using System.Text.Json;
using SpiegelForge.Sentinel.AiGateway.Services;

namespace SpiegelForge.Sentinel.AiGateway.Middleware;

/// <summary>Maps expected AI gateway failures to safe Problem Details responses.</summary>
public sealed class GatewayExceptionHandler(ILogger<GatewayExceptionHandler> logger) : IExceptionHandler
{
    /// <inheritdoc />
    public async ValueTask<bool> TryHandleAsync(
        HttpContext httpContext,
        Exception exception,
        CancellationToken cancellationToken)
    {
        if (exception is OperationCanceledException && httpContext.RequestAborted.IsCancellationRequested)
        {
            return false;
        }

        var (statusCode, title, detail) = exception switch
        {
            InvalidAnalysisRequestException => (
                StatusCodes.Status400BadRequest,
                "Invalid analysis request",
                exception.Message),
            AnalysisUnavailableException => (
                StatusCodes.Status503ServiceUnavailable,
                "Local AI unavailable",
                "Configure a local Ollama model before requesting an analysis."),
            LocalOllamaModelUnavailableException => (
                StatusCodes.Status503ServiceUnavailable,
                "Local Ollama model unavailable",
                "Install the configured model on the local Ollama server. Ollama cloud models are not supported."),
            InvalidAnalysisResponseException => (
                StatusCodes.Status502BadGateway,
                "Invalid model response",
                "The local AI model returned a response that Sentinel could not safely use."),
            AiProviderUnavailableException => (
                StatusCodes.Status502BadGateway,
                "Local AI request failed",
                "The configured local AI provider could not complete the analysis."),
            OperationCanceledException => (
                StatusCodes.Status504GatewayTimeout,
                "Local AI request timed out",
                "The local AI provider did not complete the analysis in time."),
            JsonException => (
                StatusCodes.Status400BadRequest,
                "Invalid JSON request",
                "The request body is not valid JSON or is missing required fields."),
            BadHttpRequestException badRequest => (
                badRequest.StatusCode,
                badRequest.StatusCode == StatusCodes.Status413PayloadTooLarge ? "Request body too large" : "Invalid HTTP request",
                badRequest.StatusCode == StatusCodes.Status413PayloadTooLarge
                    ? "The request exceeds the configured gateway size limit."
                    : "The request could not be processed."),
            _ => (0, "", "")
        };

        if (statusCode == 0)
        {
            return false;
        }

        logger.LogWarning("AI gateway request failed with status {StatusCode}: {Title}", statusCode, title);
        httpContext.Response.StatusCode = statusCode;
        await TypedResults.Problem(new ProblemDetails
        {
            Status = statusCode,
            Title = title,
            Detail = detail,
            Instance = httpContext.Request.Path
        }).ExecuteAsync(httpContext);
        return true;
    }
}
