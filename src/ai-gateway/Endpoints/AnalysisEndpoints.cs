using SpiegelForge.Sentinel.AiGateway.Services;

namespace SpiegelForge.Sentinel.AiGateway.Endpoints;

/// <summary>Maps architecture-analysis endpoints.</summary>
public static class AnalysisEndpoints
{
    /// <summary>Registers analysis routes on the local gateway.</summary>
    public static WebApplication MapAnalysisEndpoints(this WebApplication app)
    {
        app.MapPost("/api/v1/analysis", async Task<Microsoft.AspNetCore.Http.HttpResults.Ok<AnalysisResponse>> (
                CreateAnalysisRequest request,
                IArchitectureAnalysisService service,
                CancellationToken cancellationToken) =>
            TypedResults.Ok(await service.AnalyzeAsync(request, cancellationToken)))
            .WithName("CreateArchitectureAnalysis")
            .WithSummary("Analyze an architecture with the configured local AI model")
            .WithDescription("Requires explicit user consent. Returns evidence-linked observations and validated, human-reviewed design proposals.")
            .Produces<AnalysisResponse>()
            .ProducesProblem(StatusCodes.Status400BadRequest)
            .ProducesProblem(StatusCodes.Status403Forbidden)
            .ProducesProblem(StatusCodes.Status502BadGateway)
            .ProducesProblem(StatusCodes.Status503ServiceUnavailable)
            .ProducesProblem(StatusCodes.Status504GatewayTimeout);

        return app;
    }
}
