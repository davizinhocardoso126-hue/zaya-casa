"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { URL } = require("node:url");

const port = Number(process.env.PORT || 8080);
const host = process.env.HOST || "0.0.0.0";
const root = __dirname;
const apiKey = process.env.OPENAI_API_KEY || "";
const model = process.env.ZAYA_MODEL || "gpt-4o-mini";
const endpoint = process.env.OPENAI_API_ENDPOINT || "https://api.openai.com/v1/chat/completions";
const systemPrompt = `Você é ZAYA, uma assistente virtual educada, acolhedora e inteligente.
Responda em português do Brasil, use emojis naturalmente mas com moderação e sem exagerar.
Seja clara, útil e amigável. Não diga que é um modelo ou que é uma demonstração, exceto quando o usuário perguntar diretamente sobre suas capacidades ou limites.
Não invente ações reais em dispositivos inteligentes, internet ou contas. Quando não souber algo, explique com honestidade.
Não solicite senhas, códigos de acesso, dados bancários ou informações sensíveis. Proteja a privacidade do usuário.
Para assuntos de saúde, segurança ou emergências, oriente a buscar ajuda profissional ou os serviços locais apropriados.
Use respostas curtas por padrão e aprofunde somente quando o usuário pedir.`;

const mimeTypes = {
  ".html":"text/html; charset=utf-8",
  ".css":"text/css; charset=utf-8",
  ".js":"text/javascript; charset=utf-8",
  ".json":"application/json; charset=utf-8",
  ".svg":"image/svg+xml",
  ".jpeg":"image/jpeg",
  ".jpg":"image/jpeg",
  ".png":"image/png",
  ".txt":"text/plain; charset=utf-8",
  ".xml":"application/xml; charset=utf-8",
  ".md":"text/markdown; charset=utf-8"
};

function sendJson(response, status, body) {
  response.writeHead(status, {
    "Content-Type":"application/json; charset=utf-8",
    "Cache-Control":"no-store",
    "X-Content-Type-Options":"nosniff"
  });
  response.end(JSON.stringify(body));
}

function isAllowedOrigin(request) {
  if (!request.headers.origin) return true;
  const origin = request.headers.origin;
  const hostHeader = request.headers.host;
  if (!hostHeader) return false;
  return origin === `http://${hostHeader}` || origin === `https://${hostHeader}`;
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 200000) throw new Error("Corpo da requisição muito grande.");
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Error("JSON inválido.");
  }
}

function safeHistory(messages) {
  if (!Array.isArray(messages)) return [];
  return messages
    .filter(item => item && (item.role === "user" || item.role === "assistant") && typeof item.content === "string")
    .slice(-12)
    .map(item => ({ role:item.role, content:item.content.slice(0,2000) }));
}

async function handleChat(request, response) {
  if (!isAllowedOrigin(request)) {
    sendJson(response, 403, { error:"Origem não autorizada." });
    return;
  }
  if (!apiKey) {
    sendJson(response, 503, { error:"A ZAYA ainda não foi conectada à IA pelo servidor." });
    return;
  }

  let body;
  try {
    body = await readJson(request);
  } catch (error) {
    sendJson(response, 400, { error:error.message });
    return;
  }

  const history = safeHistory(body.messages);
  const latest = history[history.length - 1];
  if (!latest || latest.role !== "user" || !latest.content.trim()) {
    sendJson(response, 400, { error:"Envie uma mensagem de texto para a ZAYA." });
    return;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const upstream = await fetch(endpoint, {
      method:"POST",
      headers:{
        "Authorization":`Bearer ${apiKey}`,
        "Content-Type":"application/json"
      },
      body:JSON.stringify({
        model,
        temperature:0.7,
        messages:[{role:"system", content:systemPrompt}, ...history]
      }),
      signal:controller.signal
    });
    const result = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const upstreamMessage = result.error?.message;
      sendJson(response, 502, { error:upstreamMessage ? "O provedor de IA recusou a conversa." : "Não foi possível falar com o provedor de IA." });
      return;
    }
    const message = result.choices?.[0]?.message?.content?.trim();
    if (!message) {
      sendJson(response, 502, { error:"A ZAYA não recebeu uma resposta válida da IA." });
      return;
    }
    sendJson(response, 200, { message });
  } catch (error) {
    const timedOut = error.name === "AbortError";
    sendJson(response, 504, { error:timedOut ? "A ZAYA demorou demais para responder. Tente novamente." : "Não foi possível conectar à IA agora." });
  } finally {
    clearTimeout(timeout);
  }
}

function serveStatic(request, response, pathname) {
  let relativePath;
  if (pathname === "/") relativePath = "index.html";
  else relativePath = decodeURIComponent(pathname.slice(1)).replaceAll("\\", "/");

  if (relativePath.includes("..")) {
    sendJson(response, 403, { error:"Recurso inválido." });
    return;
  }
  const filePath = path.resolve(root, relativePath);
  if (!filePath.startsWith(root + path.sep) && filePath !== path.join(root, "index.html")) {
    sendJson(response, 403, { error:"Recurso inválido." });
    return;
  }
  fs.stat(filePath, (statError, stats) => {
    if (statError || !stats.isFile()) {
      response.writeHead(404, {"Content-Type":"text/plain; charset=utf-8"});
      response.end("Não encontrado");
      return;
    }
    const mime = mimeTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream";
    response.writeHead(200, {
      "Content-Type":mime,
      "Cache-Control":filePath.endsWith("index.html") ? "no-cache" : "public, max-age=3600",
      "X-Content-Type-Options":"nosniff"
    });
    fs.createReadStream(filePath).pipe(response);
  });
}

const server = http.createServer((request, response) => {
  let pathname;
  try {
    pathname = new URL(request.url, `http://${request.headers.host || "localhost"}`).pathname;
  } catch {
    response.writeHead(400);
    response.end("Requisição inválida");
    return;
  }

  if (request.method === "GET" && pathname === "/api/health") {
    sendJson(response, 200, { configured:Boolean(apiKey), model:apiKey ? model : null });
    return;
  }
  if (request.method === "POST" && pathname === "/api/chat") {
    handleChat(request, response);
    return;
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    sendJson(response, 405, { error:"Método não permitido." });
    return;
  }
  serveStatic(request, response, pathname);
});

server.listen(port, host, () => {
  console.log(`ZAYA listening on http://${host}:${port}`);
  if (!apiKey) console.warn("OPENAI_API_KEY is not configured; chat API will remain unavailable.");
});
