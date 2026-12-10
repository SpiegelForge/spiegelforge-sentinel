using System.Net;
using System.Text;
using Microsoft.Extensions.AI;
using Microsoft.Extensions.Logging.Abstractions;
using SpiegelForge.Sentinel.AiGateway.Services;

namespace SpiegelForge.Sentinel.AiGateway.Tests;

public sealed class OllamaAnalysisModelTests
{
    [Fact]
    public async Task Cloud_model_not_listed_as_local_is_rejected_before_chat_request()
    {
        var handler = new LocalModelsHandler("""{"models":[{"name":"qwen3:4b"}]}""");
        using var httpClient = new HttpClient(handler);
        var chatClient = new UnusedChatClient();
        var model = CreateModel(chatClient, httpClient, "gemma4:cloud");

        await Assert.ThrowsAsync<LocalOllamaModelUnavailableException>(
            () => model.GenerateJsonAsync("synthetic context", [], CancellationToken.None));

        Assert.Equal("/api/tags", handler.LastRequest?.RequestUri?.AbsolutePath);
        Assert.Equal(0, chatClient.CallCount);
    }

    [Fact]
    public async Task Installed_local_model_is_allowed_to_receive_analysis()
    {
        var handler = new LocalModelsHandler("""{"models":[{"name":"qwen3:4b"}]}""");
        using var httpClient = new HttpClient(handler);
        var chatClient = new UnusedChatClient();
        var model = CreateModel(chatClient, httpClient, "qwen3:4b");

        await Assert.ThrowsAsync<AiProviderUnavailableException>(
            () => model.GenerateJsonAsync("synthetic context", [], CancellationToken.None));

        Assert.Equal(1, chatClient.CallCount);
    }

    private static OllamaAnalysisModel CreateModel(
        IChatClient chatClient,
        HttpClient httpClient,
        string modelName) =>
        new(
            chatClient,
            new StubHttpClientFactory(httpClient),
            new Uri("http://127.0.0.1:11434"),
            modelName,
            NullLogger<OllamaAnalysisModel>.Instance);

    private sealed class LocalModelsHandler(string responseBody) : HttpMessageHandler
    {
        public HttpRequestMessage? LastRequest { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            LastRequest = request;
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(responseBody, Encoding.UTF8, "application/json")
            });
        }
    }

    private sealed class StubHttpClientFactory(HttpClient httpClient) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => httpClient;
    }

    private sealed class UnusedChatClient : IChatClient
    {
        public int CallCount { get; private set; }

        public Task<ChatResponse> GetResponseAsync(
            IEnumerable<ChatMessage> messages,
            ChatOptions? options = null,
            CancellationToken cancellationToken = default)
        {
            CallCount++;
            throw new InvalidOperationException("The test chat client does not generate responses.");
        }

        public IAsyncEnumerable<ChatResponseUpdate> GetStreamingResponseAsync(
            IEnumerable<ChatMessage> messages,
            ChatOptions? options = null,
            CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public object? GetService(Type serviceType, object? serviceKey = null) => null;

        public void Dispose()
        {
        }
    }
}
