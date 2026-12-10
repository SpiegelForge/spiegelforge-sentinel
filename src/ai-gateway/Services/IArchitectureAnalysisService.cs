namespace SpiegelForge.Sentinel.AiGateway.Services;

/// <summary>Analyzes architecture data with a configured local AI model.</summary>
public interface IArchitectureAnalysisService
{
    /// <summary>Validates and analyzes the consented architecture request.</summary>
    Task<AnalysisResponse> AnalyzeAsync(CreateAnalysisRequest request, CancellationToken cancellationToken);
}
