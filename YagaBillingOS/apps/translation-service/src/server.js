import http from "node:http";

const port = Number(process.env.PORT || 8080);
const projectId = process.env.GOOGLE_CLOUD_PROJECT;
const glossary = process.env.GOOGLE_TRANSLATION_GLOSSARY;
const allowedOrigin = process.env.YAGA_ALLOWED_ORIGIN || "https://stephenprakhasham.github.io";
const readJson = (request) => new Promise((resolve, reject) => { let body = ""; request.on("data", (chunk) => { body += chunk; }); request.on("end", () => { try { resolve(body ? JSON.parse(body) : {}); } catch { reject(new Error("Invalid JSON body")); } }); request.on("error", reject); });
const reply = (response, status, body, origin) => { response.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": origin === allowedOrigin ? origin : allowedOrigin, "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type, authorization" }); response.end(JSON.stringify(body)); };
const getAccessToken = async () => {
  if (process.env.GOOGLE_TRANSLATE_ACCESS_TOKEN) return process.env.GOOGLE_TRANSLATE_ACCESS_TOKEN;
  const metadata = await fetch("http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token", { headers: { "Metadata-Flavor": "Google" } });
  if (!metadata.ok) throw new Error("Cloud Run service identity is unavailable");
  return (await metadata.json()).access_token;
};
const translateToTamil = async (sourceText) => {
  if (!projectId) throw new Error("GOOGLE_CLOUD_PROJECT is not configured");
  const token = await getAccessToken();
  const request = { contents: [sourceText], mimeType: "text/plain", sourceLanguageCode: "en", targetLanguageCode: "ta" };
  if (glossary) request.glossaryConfig = { glossary, ignoreCase: true };
  const response = await fetch(`https://translation.googleapis.com/v3/projects/${projectId}/locations/global:translateText`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(request) });
  if (!response.ok) throw new Error(`Google Translation failed: ${response.status}`);
  const result = await response.json();
  return result.glossaryTranslations?.[0]?.translatedText || result.translations?.[0]?.translatedText;
};
http.createServer(async (request, response) => {
  const origin = request.headers.origin || "";
  if (request.method === "OPTIONS") return reply(response, 204, {}, origin);
  if (request.method === "GET" && request.url === "/health") return reply(response, 200, { status: "ok", provider: "google-cloud-translation" }, origin);
  if (request.method !== "POST" || request.url !== "/v1/translations/suggest") return reply(response, 404, { error: "Not found" }, origin);
  try {
    const { sourceText, sourceLanguage = "en", targetLanguage = "ta" } = await readJson(request);
    if (!sourceText || sourceLanguage !== "en" || targetLanguage !== "ta") return reply(response, 400, { error: "Only non-empty English-to-Tamil suggestions are supported" }, origin);
    const suggestion = await translateToTamil(String(sourceText));
    return reply(response, 200, { sourceText, sourceLanguage, targetLanguage, suggestion, status: "suggested", provider: "google-cloud-translation" }, origin);
  } catch (error) { return reply(response, 503, { error: error instanceof Error ? error.message : "Translation service unavailable", status: "pending" }, origin); }
}).listen(port, () => console.log(`YAGA translation service listening on ${port}`));

