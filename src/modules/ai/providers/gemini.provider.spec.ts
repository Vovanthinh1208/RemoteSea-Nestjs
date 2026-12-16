import { ConfigService } from "@nestjs/config";
import { GeminiProvider } from "./gemini.provider";

const generateContent = jest.fn();
jest.mock("@google/genai", () => {
  const actual = jest.requireActual("@google/genai");
  return {
    ...actual,
    GoogleGenAI: jest
      .fn()
      .mockImplementation(() => ({ models: { generateContent } })),
  };
});

const providerWith = (env: Record<string, string | undefined>) =>
  new GeminiProvider({ get: (k: string) => env[k] } as unknown as ConfigService<
    never,
    true
  >);

describe("GeminiProvider model selection", () => {
  beforeEach(() =>
    generateContent.mockReset().mockResolvedValue({ text: "{}" }),
  );

  it("calls the model named by GEMINI_MODEL and reports it", async () => {
    const result = await providerWith({
      GEMINI_API_KEY: "k",
      GEMINI_MODEL: "gemini-3.5-flash",
    }).complete({ system: "s", prompt: "p", maxTokens: 100 });
    expect(generateContent).toHaveBeenCalledWith(
      expect.objectContaining({ model: "gemini-3.5-flash" }),
    );
    expect(result.model).toBe("gemini-3.5-flash");
  });

  it("falls back to gemini-3.6-flash when GEMINI_MODEL is not provided", async () => {
    await providerWith({ GEMINI_API_KEY: "k" }).complete({
      system: "s",
      prompt: "p",
      maxTokens: 100,
    });
    expect(generateContent).toHaveBeenCalledWith(
      expect.objectContaining({ model: "gemini-3.6-flash" }),
    );
  });

  it("returns a controlled 503 when the provider fails (e.g. quota exhausted)", async () => {
    generateContent.mockRejectedValue(new Error("429 RESOURCE_EXHAUSTED"));
    await expect(
      providerWith({ GEMINI_API_KEY: "k" }).complete({
        system: "s",
        prompt: "p",
        maxTokens: 100,
      }),
    ).rejects.toMatchObject({ status: 503 });
  });
});
