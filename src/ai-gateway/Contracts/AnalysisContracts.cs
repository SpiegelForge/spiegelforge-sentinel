using System.ComponentModel.DataAnnotations;

namespace SpiegelForge.Sentinel.AiGateway;

/// <summary>Requests a local analysis of an architecture and its existing engineering evidence.</summary>
public sealed record CreateAnalysisRequest
{
    /// <summary>Confirms that the user authorizes this project data to be sent to the configured local Ollama model.</summary>
    [Required]
    public required bool ConsentAcknowledged { get; init; }

    /// <summary>The architecture to analyze.</summary>
    [Required]
    public required AnalysisArchitectureRequest Architecture { get; init; }

    /// <summary>Deterministic security findings already present in the project.</summary>
    [MaxLength(100)]
    public IReadOnlyList<AnalysisFindingRequest> Findings { get; init; } = [];

    /// <summary>The most recent completed simulation summary, if one exists.</summary>
    public AnalysisSimulationRequest? Simulation { get; init; }
}

/// <summary>Architecture details supplied for local analysis.</summary>
public sealed record AnalysisArchitectureRequest
{
    /// <summary>The architecture name.</summary>
    [Required, StringLength(120, MinimumLength = 1)]
    public required string Name { get; init; }

    /// <summary>The architecture description.</summary>
    [StringLength(1_000)]
    public string Description { get; init; } = "";

    /// <summary>Components and declared controls in the architecture.</summary>
    [Required, MinLength(1), MaxLength(100)]
    public required IReadOnlyList<AnalysisComponentRequest> Components { get; init; }

    /// <summary>Directed data flows between components.</summary>
    [MaxLength(300)]
    public IReadOnlyList<AnalysisConnectionRequest> Connections { get; init; } = [];

    /// <summary>Declared trust boundaries.</summary>
    [MaxLength(50)]
    public IReadOnlyList<AnalysisTrustBoundaryRequest> TrustBoundaries { get; init; } = [];
}

/// <summary>A component and its relevant declared architecture properties.</summary>
public sealed record AnalysisComponentRequest
{
    /// <summary>Stable component identifier.</summary>
    [Required, StringLength(80, MinimumLength = 1)]
    public required string Id { get; init; }

    /// <summary>Component kind, such as service, database, or gateway.</summary>
    [Required, StringLength(20, MinimumLength = 1)]
    public required string Type { get; init; }

    /// <summary>Display name.</summary>
    [Required, StringLength(120, MinimumLength = 1)]
    public required string Name { get; init; }

    /// <summary>Optional component description.</summary>
    [StringLength(1_000)]
    public string Description { get; init; } = "";

    /// <summary>Declared replica count.</summary>
    [Range(1, 25)]
    public required int Replicas { get; init; }

    /// <summary>Declared service latency in milliseconds.</summary>
    [Range(0, 60_000)]
    public required double ServiceLatencyMs { get; init; }

    /// <summary>Declared concurrent processing capacity.</summary>
    [Range(1, 1_000)]
    public required int Concurrency { get; init; }

    /// <summary>Declared availability from zero to one.</summary>
    [Range(0, 1)]
    public required double Availability { get; init; }

    /// <summary>Declared data classification.</summary>
    [Required, StringLength(20, MinimumLength = 1)]
    public required string DataClassification { get; init; }

    /// <summary>Trust-boundary identifier assigned to this component.</summary>
    [Required, StringLength(80, MinimumLength = 1)]
    public required string TrustBoundaryId { get; init; }

    /// <summary>Security control declarations by control name.</summary>
    [Required]
    public required IReadOnlyDictionary<string, string> Controls { get; init; }
}

/// <summary>A directed data flow between two architecture components.</summary>
public sealed record AnalysisConnectionRequest
{
    /// <summary>Stable connection identifier.</summary>
    [Required, StringLength(80, MinimumLength = 1)]
    public required string Id { get; init; }

    /// <summary>Source component identifier.</summary>
    [Required, StringLength(80, MinimumLength = 1)]
    public required string Source { get; init; }

    /// <summary>Target component identifier.</summary>
    [Required, StringLength(80, MinimumLength = 1)]
    public required string Target { get; init; }

    /// <summary>Optional flow label.</summary>
    [StringLength(120)]
    public string Label { get; init; } = "";
}

/// <summary>A declared trust boundary.</summary>
public sealed record AnalysisTrustBoundaryRequest
{
    /// <summary>Stable trust-boundary identifier.</summary>
    [Required, StringLength(80, MinimumLength = 1)]
    public required string Id { get; init; }

    /// <summary>Trust-boundary name.</summary>
    [Required, StringLength(120, MinimumLength = 1)]
    public required string Name { get; init; }

    /// <summary>Optional trust-boundary description.</summary>
    [StringLength(1_000)]
    public string Description { get; init; } = "";
}

/// <summary>A deterministic security finding and its evidence.</summary>
public sealed record AnalysisFindingRequest
{
    /// <summary>Stable finding identifier.</summary>
    [Required, StringLength(100, MinimumLength = 1)]
    public required string Id { get; init; }

    /// <summary>Finding title.</summary>
    [Required, StringLength(200, MinimumLength = 1)]
    public required string Title { get; init; }

    /// <summary>Finding severity.</summary>
    [Required, StringLength(20, MinimumLength = 1)]
    public required string Severity { get; init; }

    /// <summary>Rule-generated description.</summary>
    [Required, StringLength(2_000, MinimumLength = 1)]
    public required string Description { get; init; }

    /// <summary>Rule-generated recommendation.</summary>
    [Required, StringLength(2_000, MinimumLength = 1)]
    public required string Recommendation { get; init; }

    /// <summary>Evidence references attached to the finding.</summary>
    [MaxLength(20)]
    public IReadOnlyList<AnalysisEvidenceRequest> Evidence { get; init; } = [];

    /// <summary>Component identifiers related to the finding.</summary>
    [MaxLength(100)]
    public IReadOnlyList<string> ComponentIds { get; init; } = [];
}

/// <summary>Evidence already captured by Sentinel.</summary>
public sealed record AnalysisEvidenceRequest
{
    /// <summary>Stable evidence identifier.</summary>
    [Required, StringLength(120, MinimumLength = 1)]
    public required string Id { get; init; }

    /// <summary>Evidence label.</summary>
    [Required, StringLength(200, MinimumLength = 1)]
    public required string Label { get; init; }

    /// <summary>Evidence detail.</summary>
    [Required, StringLength(2_000, MinimumLength = 1)]
    public required string Detail { get; init; }

    /// <summary>Components associated with this evidence.</summary>
    [MaxLength(100)]
    public IReadOnlyList<string> ComponentIds { get; init; } = [];
}

/// <summary>Summary metrics from a completed local simulation.</summary>
public sealed record AnalysisSimulationRequest
{
    /// <summary>Evidence identifier for the simulation run.</summary>
    [Required, StringLength(120, MinimumLength = 1)]
    public required string EvidenceId { get; init; }

    /// <summary>Scenario identifier.</summary>
    [Required, StringLength(40, MinimumLength = 1)]
    public required string Scenario { get; init; }

    /// <summary>Simulation completion status.</summary>
    [Required, StringLength(20, MinimumLength = 1)]
    public required string Status { get; init; }

    /// <summary>Number of generated requests.</summary>
    [Range(0, 1_000_000)]
    public required int Generated { get; init; }

    /// <summary>Number of completed requests.</summary>
    [Range(0, 1_000_000)]
    public required int Completed { get; init; }

    /// <summary>Number of rejected requests.</summary>
    [Range(0, 1_000_000)]
    public required int Rejected { get; init; }

    /// <summary>Number of dropped requests.</summary>
    [Range(0, 1_000_000)]
    public required int Dropped { get; init; }

    /// <summary>Number of timed-out requests.</summary>
    [Range(0, 1_000_000)]
    public required int TimedOut { get; init; }

    /// <summary>Number of requests still in flight when the completed run ended.</summary>
    [Range(0, 1_000_000)]
    public required int InFlight { get; init; }

    /// <summary>Measured P95 latency in milliseconds, if available.</summary>
    [Range(0, 3_600_000)]
    public double? P95LatencyMs { get; init; }

    /// <summary>Per-component simulation measurements.</summary>
    [MaxLength(100)]
    public IReadOnlyList<AnalysisComponentMetricRequest> Components { get; init; } = [];
}

/// <summary>A component measurement from a simulation run.</summary>
public sealed record AnalysisComponentMetricRequest
{
    /// <summary>Measured component identifier.</summary>
    [Required, StringLength(80, MinimumLength = 1)]
    public required string ComponentId { get; init; }

    /// <summary>Measured utilization from zero to one, if available.</summary>
    [Range(0, 1)]
    public double? Utilization { get; init; }

    /// <summary>Maximum observed queue depth, if available.</summary>
    [Range(0, 100_000)]
    public int? MaximumQueueDepth { get; init; }

    /// <summary>Measured availability from zero to one, if available.</summary>
    [Range(0, 1)]
    public double? Availability { get; init; }
}

/// <summary>An evidence-grounded observation returned by the local model.</summary>
public sealed record AnalysisObservationResponse(
    string Title,
    string Detail,
    IReadOnlyList<string> EvidenceIds);

/// <summary>A proposed replica-count change requiring human review.</summary>
public sealed record AnalysisProposalResponse(
    string Title,
    string ComponentId,
    int BeforeReplicas,
    int AfterReplicas,
    string Rationale,
    IReadOnlyList<string> EvidenceIds);

/// <summary>Validated AI analysis and reviewable proposals.</summary>
public sealed record AnalysisResponse(
    string Summary,
    IReadOnlyList<AnalysisObservationResponse> Observations,
    IReadOnlyList<AnalysisProposalResponse> Proposals,
    DateTimeOffset GeneratedAt,
    string Provider);

/// <summary>Non-sensitive local AI gateway health information.</summary>
public sealed record GatewayStatusResponse(string Status, bool ModelConfigured);
