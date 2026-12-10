using System.Net;
using System.Text.Json.Serialization;
using Microsoft.Extensions.AI;
using OllamaSharp;
using SpiegelForge.Sentinel.AiGateway;
using SpiegelForge.Sentinel.AiGateway.Endpoints;
using SpiegelForge.Sentinel.AiGateway.Middleware;
using SpiegelForge.Sentinel.AiGateway.Services;

var builder = WebApplication.CreateBuilder(args);
var model = builder.Configuration["SentinelAi:Model"];
var ollamaAddress = builder.Configuration["SentinelAi:OllamaAddress"] ?? "http://127.0.0.1:11434";
var port = builder.Configuration.GetValue("SentinelAi:Port", 5182);
var allowedOrigins = new HashSet<string>(StringComparer.Ordinal)
{
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "https://sentinel.spiegelforge.dk"
};

if (port is < 1024 or > 65535)
{
    throw new InvalidOperationException("SentinelAi:Port must be between 1024 and 65535.");
}

if (!Uri.TryCreate(ollamaAddress, UriKind.Absolute, out var ollamaUri)
    || ollamaUri.Scheme != Uri.UriSchemeHttp
    || !ollamaUri.IsLoopback
    || !string.IsNullOrEmpty(ollamaUri.UserInfo))
{
    throw new InvalidOperationException("SentinelAi:OllamaAddress must be an unauthenticated HTTP loopback address.");
}

builder.WebHost.ConfigureKestrel(options =>
{
    options.Limits.MaxRequestBodySize = 262_144;
    options.Listen(IPAddress.Loopback, port);
});
builder.Services.AddOpenApi();
builder.Services.AddHttpClient();
builder.Services.AddValidation();
builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<GatewayExceptionHandler>();
builder.Services.ConfigureHttpJsonOptions(options =>
{
    options.SerializerOptions.NumberHandling = JsonNumberHandling.Strict;
    options.SerializerOptions.PropertyNameCaseInsensitive = false;
    options.SerializerOptions.AllowDuplicateProperties = false;
    options.SerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull;
});

builder.Services.AddCors(options => options.AddDefaultPolicy(policy =>
{
    policy.WithOrigins([.. allowedOrigins])
        .WithMethods("GET", "POST")
        .WithHeaders("Content-Type");
}));

builder.Services.AddSingleton<IArchitectureAnalysisService, ArchitectureAnalysisService>();
builder.Services.AddSingleton(new GatewayConfiguration(!string.IsNullOrWhiteSpace(model)));

if (!string.IsNullOrWhiteSpace(model))
{
    builder.Services.AddSingleton<IChatClient>(_ => new OllamaApiClient(ollamaUri, model));
    builder.Services.AddSingleton<IAiAnalysisModel>(services => new OllamaAnalysisModel(
        services.GetRequiredService<IChatClient>(),
        services.GetRequiredService<IHttpClientFactory>(),
        ollamaUri,
        model,
        services.GetRequiredService<ILogger<OllamaAnalysisModel>>()));
}
else
{
    builder.Services.AddSingleton<IAiAnalysisModel, UnconfiguredAiAnalysisModel>();
}

var app = builder.Build();

app.UseExceptionHandler();
app.UseStatusCodePages();
app.Use(async (context, next) =>
{
    if (context.Request.Headers.TryGetValue("Origin", out var origin)
        && !allowedOrigins.Contains(origin.ToString()))
    {
        context.Response.StatusCode = StatusCodes.Status403Forbidden;
        await Results.Problem(
            statusCode: StatusCodes.Status403Forbidden,
            title: "Origin not allowed",
            detail: "The AI gateway does not accept browser requests from this origin.")
            .ExecuteAsync(context);
        return;
    }

    var host = context.Request.Host.Host;
    var validHost = string.Equals(host, "localhost", StringComparison.OrdinalIgnoreCase)
        || IPAddress.TryParse(host, out var address) && IPAddress.IsLoopback(address);
    if (!validHost)
    {
        context.Response.StatusCode = StatusCodes.Status400BadRequest;
        await Results.Problem(
            statusCode: StatusCodes.Status400BadRequest,
            title: "Invalid host",
            detail: "The AI gateway accepts requests addressed to a loopback host only.")
            .ExecuteAsync(context);
        return;
    }

    await next(context);
});
app.UseCors();

app.MapGet("/health", (GatewayConfiguration configuration) =>
        TypedResults.Ok(new GatewayStatusResponse("ready", configuration.IsModelConfigured)))
    .WithName("GetGatewayStatus")
    .WithSummary("Check local AI gateway configuration")
    .WithDescription("Reports whether a local Ollama model is configured. It does not expose model or host details.")
    .Produces<GatewayStatusResponse>();

app.MapAnalysisEndpoints();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
}

app.Run();

/// <summary>Non-sensitive configuration state exposed by the local gateway.</summary>
public sealed record GatewayConfiguration(bool IsModelConfigured);

/// <summary>Entry point for the local Sentinel AI gateway.</summary>
public partial class Program;
