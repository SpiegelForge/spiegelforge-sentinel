namespace SpiegelForge.Sentinel.AiGateway.Services;

internal static class AnalysisRequestValidator
{
    private static readonly HashSet<string> ComponentTypes =
    [
        "client", "gateway", "service", "database", "cache", "queue", "worker", "external"
    ];

    private static readonly HashSet<string> DataClassifications =
    [
        "public", "internal", "confidential", "restricted"
    ];

    private static readonly HashSet<string> ControlNames =
    [
        "authentication", "authorization", "transportEncryption", "rateLimiting", "auditLogging", "resilience"
    ];

    private static readonly HashSet<string> ControlValues =
    [
        "declared", "absent", "unknown", "assumed"
    ];

    private static readonly HashSet<string> ScenarioIds =
    [
        "baseline", "traffic-spike", "service-failure", "database-degradation",
        "queue-saturation", "abusive-traffic", "dependency-outage", "recovery-after-failure"
    ];

    public static void Validate(CreateAnalysisRequest request)
    {
        if (request.Architecture is null
            || request.Architecture.Components is null
            || request.Architecture.Connections is null
            || request.Architecture.TrustBoundaries is null
            || request.Findings is null)
        {
            throw new InvalidAnalysisRequestException("The architecture and its collections are required.");
        }

        if (!request.ConsentAcknowledged)
        {
            throw new InvalidAnalysisRequestException(
                "Explicit consent is required before project data can be sent to the local AI model.");
        }

        var architecture = request.Architecture;
        var components = architecture.Components;
        if (components.Any(component => component is null)
            || string.IsNullOrWhiteSpace(architecture.Name))
        {
            throw new InvalidAnalysisRequestException("The architecture must have a name and non-null components.");
        }

        if (architecture.TrustBoundaries.Any(boundary => boundary is null))
        {
            throw new InvalidAnalysisRequestException("Each trust boundary must have a valid identifier.");
        }

        var componentIds = components.Select(component => component.Id).ToHashSet(StringComparer.Ordinal);
        var boundaryIds = architecture.TrustBoundaries.Select(boundary => boundary.Id).ToHashSet(StringComparer.Ordinal);

        if (componentIds.Count != components.Count)
        {
            throw new InvalidAnalysisRequestException("Component identifiers must be unique.");
        }

        if (boundaryIds.Count != architecture.TrustBoundaries.Count)
        {
            throw new InvalidAnalysisRequestException("Trust-boundary identifiers must be unique.");
        }

        foreach (var component in components)
        {
            if (component.Controls is null || string.IsNullOrWhiteSpace(component.Name))
            {
                throw new InvalidAnalysisRequestException("Each architecture component must include its control declarations.");
            }

            if (!ComponentTypes.Contains(component.Type))
            {
                throw new InvalidAnalysisRequestException("The architecture contains an unsupported component type.");
            }

            if (!DataClassifications.Contains(component.DataClassification))
            {
                throw new InvalidAnalysisRequestException("The architecture contains an unsupported data classification.");
            }

            if (!boundaryIds.Contains(component.TrustBoundaryId))
            {
                throw new InvalidAnalysisRequestException("A component refers to a trust boundary that does not exist.");
            }

            if (component.Controls.Count != ControlNames.Count
                || component.Controls.Any(control =>
                    !ControlNames.Contains(control.Key) || !ControlValues.Contains(control.Value)))
            {
                throw new InvalidAnalysisRequestException("A component contains an unsupported security-control declaration.");
            }
        }

        var connectionIds = new HashSet<string>(StringComparer.Ordinal);
        foreach (var connection in architecture.Connections)
        {
            if (connection is null)
            {
                throw new InvalidAnalysisRequestException("Each data flow must include valid component endpoints.");
            }

            if (!connectionIds.Add(connection.Id)
                || connection.Source == connection.Target
                || !componentIds.Contains(connection.Source)
                || !componentIds.Contains(connection.Target))
            {
                throw new InvalidAnalysisRequestException("A data flow refers to invalid component endpoints.");
            }
        }

        var findingIds = new HashSet<string>(StringComparer.Ordinal);
        var evidenceIds = new HashSet<string>(StringComparer.Ordinal);
        foreach (var finding in request.Findings)
        {
            if (finding is null || finding.ComponentIds is null || finding.Evidence is null)
            {
                throw new InvalidAnalysisRequestException("Each security finding must include valid evidence collections.");
            }

            if (!findingIds.Add(finding.Id)
                || finding.ComponentIds.Any(id => !componentIds.Contains(id)))
            {
                throw new InvalidAnalysisRequestException("A security finding refers to a component that does not exist.");
            }

            foreach (var evidence in finding.Evidence)
            {
                if (evidence is null || evidence.ComponentIds is null)
                {
                    throw new InvalidAnalysisRequestException("Each evidence reference must include valid component references.");
                }

                if (!evidenceIds.Add(evidence.Id)
                    || evidence.ComponentIds.Any(id => !componentIds.Contains(id)))
                {
                    throw new InvalidAnalysisRequestException("Evidence identifiers must be unique and reference existing components.");
                }
            }
        }

        if (request.Simulation is { } simulation)
        {
            if (simulation.Components is null
                || simulation.Components.Any(metric => metric is null || !componentIds.Contains(metric.ComponentId)))
            {
                throw new InvalidAnalysisRequestException("Simulation evidence refers to a component that does not exist.");
            }

            if (simulation.Status != "complete"
                || !ScenarioIds.Contains(simulation.Scenario)
                || simulation.Generated != simulation.Completed + simulation.Rejected
                    + simulation.Dropped + simulation.TimedOut + simulation.InFlight)
            {
                throw new InvalidAnalysisRequestException("Simulation evidence must be complete and reconcile all request outcomes.");
            }
        }
    }
}

/// <summary>Indicates that submitted architecture or evidence data failed validation.</summary>
public sealed class InvalidAnalysisRequestException(string message) : Exception(message);
