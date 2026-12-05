
const encoder = new TextEncoder();
const SESSION_DURATION = 12 * 60 * 60 * 1000;

function json(data, status = 200, headers = {}) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      ...headers
    }
  });
}

function getCookie(request, name) {
  const cookies = request.headers.get("Cookie") || "";
  const item = cookies.split(";").map(x => x.trim())
    .find(x => x.startsWith(name + "="));

  return item ? item.slice(name.length + 1) : null;
}

async function getKey(secret) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

function toBase64Url(bytes) {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fromBase64Url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(
    atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")),
    c => c.charCodeAt(0)
  );
}

async function createSession(secret) {
  const issued = Date.now().toString();
  const key = await getKey(secret);

  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(issued)
  );

  return issued + "." + toBase64Url(signature);
}

async function verifySession(request, secret) {
  const token = getCookie(request, "zino_admin");
  if (!token) return false;

  try {
    const parts = token.split(".");
    if (parts.length !== 2) return false;

    const issued = Number(parts[0]);
    const age = Date.now() - issued;

    if (
      !Number.isFinite(issued) ||
      age < 0 ||
      age > SESSION_DURATION
    ) return false;

    const key = await getKey(secret);

    return await crypto.subtle.verify(
      "HMAC",
      key,
      fromBase64Url(parts[1]),
      encoder.encode(parts[0])
    );
  } catch {
    return false;
  }
}

export async function onRequestPost({ request, env }) {
  if (!env.ADMIN_PASSWORD) {
    return json({ success: false, error: "تنظیمات رمز مدیریت ناقص است" }, 500);
  }

  try {
    const data = await request.json();
    const supplied = encoder.encode(String(data.password || ""));
    const expected = encoder.encode(env.ADMIN_PASSWORD);

    let difference = supplied.length ^ expected.length;
    const length = Math.max(supplied.length, expected.length);

    for (let i = 0; i < length; i++) {
      difference |= (supplied[i] || 0) ^ (expected[i] || 0);
    }

    if (difference !== 0) {
      return json({ success: false, error: "رمز عبور اشتباه است" }, 401);
    }

    const token = await createSession(env.ADMIN_PASSWORD);

    return json(
      { success: true, message: "ورود موفق بود" },
      200,
      {
        "Set-Cookie":
          `zino_admin=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=43200`
      }
    );
  } catch {
    return json({ success: false, error: "درخواست نامعتبر است" }, 400);
  }
}

export async function onRequestGet({ request, env }) {
  const authenticated = env.ADMIN_PASSWORD
    ? await verifySession(request, env.ADMIN_PASSWORD)
    : false;

  return json({ success: authenticated });
}

export async function onRequestDelete() {
  return json(
    { success: true },
    200,
    {
      "Set-Cookie":
        "zino_admin=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0"
    }
  );
}
