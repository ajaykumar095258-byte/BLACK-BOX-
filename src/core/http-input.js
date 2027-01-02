export class HttpInputError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = "HttpInputError";
    this.statusCode = statusCode;
  }
}

export async function readJson(req, maxBytes = 100000) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new TypeError("maxBytes must be a positive safe integer");
  const declaredLength = Number(req.headers?.["content-length"]);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    req.resume?.();
    throw new HttpInputError("request body too large", 413);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > maxBytes) {
      req.resume?.();
      throw new HttpInputError("request body too large", 413);
    }
    chunks.push(buffer);
  }
  try {
    const raw = Buffer.concat(chunks).toString("utf8");
    const value = JSON.parse(raw || "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new HttpInputError("JSON body must be an object");
    }
    return value;
  } catch (error) {
    if (error instanceof HttpInputError) throw error;
    throw new HttpInputError("invalid JSON body");
  }
}
