using System.Text.Json;

namespace SpiegelForge.Sentinel.AiGateway.Services;

/// <summary>Builds evidence context and validates model-generated analysis before returning it.</summary>
public sealed class ArchitectureAnalysisService(
    IAiAnalysisModel model,
    ILogger<ArchitectureAnalysisService> logger) : IArchitectureAnalysisService
{
    private static readonly JsonSerializerOptions WebJsonOptions = new(JsonSerializerDefaults.Web);

    /// <inheritdoc />
    public async Task<AnalysisResponse> AnalyzeAsync(
        CreateAnalysisRequest request,
        CancellationToken cancellationToken)
    {
        AnalysisRequestValidator.Validate(request);

        var evidenceIds = BuildEvidenceIds(request);
        var prompt = JsonSerializer.Serialize(new
        {
            architecture = request.Architecture,
            findings = request.Findings,
            simulation = request.Simulation,
            availableEvidenceIds = evidenceIds
        }, WebJsonOptions);

        var generatedJson = await model.GenerateJsonAsync(
            prompt,
            evidenceIds.Order(StringComparer.Ordinal).ToArray(),
            cancellationToken);
        if (string.IsNullOrWhiteSpace(generatedJson) || generatedJson.Length > 32_000)
        {
            throw new InvalidAnalysisResponseException();
        }

        AnalysisModelOutput output;
        try
        {
            output = JsonSerializer.Deserialize<AnalysisModelOutput>(generatedJson, WebJsonOptions)
                ?? throw new JsonException("The model response was empty.");
        }
        catch (JsonException exception)
        {
            logger.LogWarning("The local AI model returned a response that was not valid analysis JSON.");
            throw new InvalidAnalysisResponseException(exception);
        }

        ValidateOutput(output, request, evidenceIds);

        return new AnalysisResponse(
            output.Summary.Trim(),
            output.Observations.Select(observation => new AnalysisObservationResponse(
                observation.Title.Trim(),
                observation.Detail.Trim(),
                observation.EvidenceIds.Distinct(StringComparer.Ordinal).ToArray())).ToArray(),
            output.Proposals.Select(proposal => new AnalysisProposalResponse(
                proposal.Title.Trim(),
                proposal.ComponentId,
                proposal.BeforeReplicas,
                proposal.AfterReplicas,
                proposal.Rationale.Trim(),
                proposal.EvidenceIds.Distinct(StringComparer.Ordinal).ToArray())).ToArray(),
            DateTimeOffset.UtcNow,
            "Ollama (local)");
    }

    private static HashSet<string> BuildEvidenceIds(CreateAnalysisRequest request)
    {
        var evidenceIds = request.Architecture.Components
            .Select(component => $"component:{component.Id}")
            .Concat(request.Architecture.Connections.Select(connection => $"flow:{connection.Id}"))
            .Concat(request.Architecture.TrustBoundaries.Select(boundary => $"boundary:{boundary.Id}"))
            .Concat(request.Findings.Select(finding => $"finding:{finding.Id}"))
            .Concat(request.Findings.SelectMany(finding => finding.Evidence.Select(evidence => evidence.Id)))
            .ToHashSet(StringComparer.Ordinal);

        if (request.Simulation is { } simulation)
        {
            evidenceIds.Add(simulation.EvidenceId);
            foreach (var metric in simulation.Components)
            {
                evidenceIds.Add($"simulation:{simulation.EvidenceId}:{metric.ComponentId}");
            }
        }

        return evidenceIds;
    }

    private static void ValidateOutput(
        AnalysisModelOutput output,
        CreateAnalysisRequest request,
        HashSet<string> evidenceIds)
    {
        if (string.IsNullOrWhiteSpace(output.Summary) || output.Summary.Length > 1_200)
        {
            throw new InvalidAnalysisResponseException();
        }

        if (output.Observations is null || output.Observations.Count > 8
            || output.Proposals is null || output.Proposals.Count > 1)
        {
            throw new InvalidAnalysisResponseException();
        }

        foreach (var observation in output.Observations)
        {
            if (observation is null
                || string.IsNullOrWhiteSpace(observation.Title) || observation.Title.Length > 160
                || string.IsNullOrWhiteSpace(observation.Detail) || observation.Detail.Length > 1_200
                || !HasValidEvidence(observation.EvidenceIds, evidenceIds))
            {
                throw new InvalidAnalysisResponseException();
            }
        }

        var components = request.Architecture.Components.ToDictionary(component => component.Id, StringComparer.Ordinal);
        foreach (var proposal in output.Proposals)
        {
            if (proposal is null
                || string.IsNullOrWhiteSpace(proposal.Title) || proposal.Title.Length > 160
                || string.IsNullOrWhiteSpace(proposal.Rationale) || proposal.Rationale.Length > 1_200
                || string.IsNullOrWhiteSpace(proposal.ComponentId)
                || !components.TryGetValue(proposal.ComponentId, out var component)
                || proposal.BeforeReplicas != component.Replicas
                || proposal.AfterReplicas is < 1 or > 25
                || proposal.AfterReplicas == proposal.BeforeReplicas
                || !HasValidEvidence(proposal.EvidenceIds, evidenceIds))
            {
                throw new InvalidAnalysisResponseException();
            }
        }
    }

    private static bool HasValidEvidence(IReadOnlyList<string>? references, HashSet<string> evidenceIds) =>
        references is { Count: > 0 and <= 12 }
        && references.All(evidenceIds.Contains)
        && references.Distinct(StringComparer.Ordinal).Count() == references.Count;

    private sealed record AnalysisModelOutput
    {
        public required string Summary { get; init; }
        public required IReadOnlyList<AnalysisModelObservation> Observations { get; init; }
        public required IReadOnlyList<AnalysisModelProposal> Proposals { get; init; }
    }

    private sealed record AnalysisModelObservation
    {
        public required string Title { get; init; }
        public required string Detail { get; init; }
        public required IReadOnlyList<string> EvidenceIds { get; init; }
    }

    private sealed record AnalysisModelProposal
    {
        public required string Title { get; init; }
        public required string ComponentId { get; init; }
        public required int BeforeReplicas { get; init; }
        public required int AfterReplicas { get; init; }
        public required string Rationale { get; init; }
        public required IReadOnlyList<string> EvidenceIds { get; init; }
    }
}

/// <summary>Indicates that no local AI model has been configured.</summary>
public sealed class AnalysisUnavailableException()
    : Exception("No local AI model is configured.");

/// <summary>Indicates that model output failed parsing or safety validation.</summary>
public sealed class InvalidAnalysisResponseException(Exception? innerException = null)
    : Exception("The local AI model returned an invalid or unsupported analysis response.", innerException);
