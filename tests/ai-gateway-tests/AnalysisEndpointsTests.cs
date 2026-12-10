using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using SpiegelForge.Sentinel.AiGateway;
using SpiegelForge.Sentinel.AiGateway.Services;

namespace SpiegelForge.Sentinel.AiGateway.Tests;

public sealed class AnalysisEndpointsTests
{
    [Fact]
    public async Task Health_reports_when_no_local_model_is_configured()
    {
        using var factory = CreateFactory();
        using var client = factory.CreateClient();

        var status = await client.GetFromJsonAsync<GatewayStatusResponse>("/health");

        Assert.Equal("ready", status?.Status);
        Assert.False(status!.ModelConfigured);
    }

    [Fact]
    public async Task Consent_is_required_before_the_model_is_called()
    {
        var model = new FakeAnalysisModel(ValidResponse);
        using var factory = CreateFactory(model);
        using var client = factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/v1/analysis", CreateRequest(consentAcknowledged: false));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(0, model.CallCount);
    }

    [Fact]
    public async Task Missing_request_data_returns_validation_problem_details()
    {
        var model = new FakeAnalysisModel(ValidResponse);
        using var factory = CreateFactory(model);
        using var client = factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/v1/analysis", new { });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        Assert.Equal(0, model.CallCount);
    }

    [Fact]
    public async Task Valid_analysis_returns_only_evidence_checked_proposals()
    {
        var model = new FakeAnalysisModel(ValidResponse);
        using var factory = CreateFactory(model);
        using var client = factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/v1/analysis", CreateRequest());
        var result = await response.Content.ReadFromJsonAsync<AnalysisResponse>();

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("Ollama (local)", result?.Provider);
        Assert.Equal("component:service-1", Assert.Single(Assert.Single(result!.Observations).EvidenceIds));
        Assert.Equal("service-1", Assert.Single(result.Proposals).ComponentId);
        Assert.Equal(1, model.CallCount);
    }

    [Fact]
    public async Task Invalid_model_proposal_is_returned_as_a_safe_gateway_error()
    {
        const string invalidResponse = """
            {"summary":"Unsafe proposal","observations":[],"proposals":[
              {"title":"Invalid scale","componentId":"service-1","beforeReplicas":1,
               "afterReplicas":26,"rationale":"Out of supported bounds.","evidenceIds":["component:service-1"]}
            ]}
            """;
        using var factory = CreateFactory(new FakeAnalysisModel(invalidResponse));
        using var client = factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/v1/analysis", CreateRequest());
        var problem = await response.Content.ReadAsStringAsync();

        Assert.Equal(HttpStatusCode.BadGateway, response.StatusCode);
        Assert.Contains("could not safely use", problem, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("Out of supported bounds", problem, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Analysis_returns_service_unavailable_when_no_model_is_configured()
    {
        using var factory = CreateFactory();
        using var client = factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/v1/analysis", CreateRequest());

        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
    }

    [Fact]
    public async Task Analysis_returns_service_unavailable_when_the_model_is_not_installed_locally()
    {
        using var factory = CreateFactory(new UnavailableAnalysisModel());
        using var client = factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/v1/analysis", CreateRequest());
        var problem = await response.Content.ReadAsStringAsync();

        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.Contains("cloud models are not supported", problem, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task Unknown_browser_origin_is_rejected_before_the_model_is_called()
    {
        var model = new FakeAnalysisModel(ValidResponse);
        using var factory = CreateFactory(model);
        using var client = factory.CreateClient();
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/v1/analysis")
        {
            Content = JsonContent.Create(CreateRequest())
        };
        request.Headers.TryAddWithoutValidation("Origin", "https://untrusted.example");

        var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Equal(0, model.CallCount);
    }

    [Fact]
    public async Task Approved_development_origin_receives_cors_permission()
    {
        using var factory = CreateFactory();
        using var client = factory.CreateClient();
        using var request = new HttpRequestMessage(HttpMethod.Get, "/health");
        request.Headers.TryAddWithoutValidation("Origin", "http://localhost:5173");

        var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("http://localhost:5173", Assert.Single(response.Headers.GetValues("Access-Control-Allow-Origin")));
    }

    private static WebApplicationFactory<Program> CreateFactory(IAiAnalysisModel? model = null) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
            builder.ConfigureTestServices(services =>
            {
                if (model is not null)
                {
                    services.AddSingleton<IAiAnalysisModel>(model);
                }
            }));

    private static CreateAnalysisRequest CreateRequest(bool consentAcknowledged = true) => new()
    {
        ConsentAcknowledged = consentAcknowledged,
        Architecture = new AnalysisArchitectureRequest
        {
            Name = "Synthetic service",
            Components =
            [
                new AnalysisComponentRequest
                {
                    Id = "service-1",
                    Type = "service",
                    Name = "Profile service",
                    Replicas = 1,
                    ServiceLatencyMs = 50,
                    Concurrency = 2,
                    Availability = 1,
                    DataClassification = "internal",
                    TrustBoundaryId = "boundary-1",
                    Controls = new Dictionary<string, string>
                    {
                        ["authentication"] = "unknown",
                        ["authorization"] = "unknown",
                        ["transportEncryption"] = "unknown",
                        ["rateLimiting"] = "unknown",
                        ["auditLogging"] = "unknown",
                        ["resilience"] = "unknown"
                    }
                }
            ],
            TrustBoundaries =
            [
                new AnalysisTrustBoundaryRequest
                {
                    Id = "boundary-1",
                    Name = "Application network"
                }
            ]
        }
    };

    private const string ValidResponse = """
        {"summary":"Review the single service under equivalent workload conditions.",
         "observations":[{"title":"Single service replica","detail":"The component has one declared replica.",
           "evidenceIds":["component:service-1"]}],
         "proposals":[{"title":"Review a second replica","componentId":"service-1","beforeReplicas":1,
           "afterReplicas":2,"rationale":"Compare both designs using the same workload and seed.",
           "evidenceIds":["component:service-1"]}]}
        """;

    private sealed class FakeAnalysisModel(string response) : IAiAnalysisModel
    {
        public int CallCount { get; private set; }

        public Task<string> GenerateJsonAsync(
            string prompt,
            IReadOnlyCollection<string> allowedEvidenceIds,
            CancellationToken cancellationToken)
        {
            CallCount++;
            Assert.Contains("availableEvidenceIds", prompt, StringComparison.Ordinal);
            Assert.Contains("component:service-1", allowedEvidenceIds);
            return Task.FromResult(response);
        }
    }

    private sealed class UnavailableAnalysisModel : IAiAnalysisModel
    {
        public Task<string> GenerateJsonAsync(
            string prompt,
            IReadOnlyCollection<string> allowedEvidenceIds,
            CancellationToken cancellationToken) =>
            throw new LocalOllamaModelUnavailableException();
    }
}
