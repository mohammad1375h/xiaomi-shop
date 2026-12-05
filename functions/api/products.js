
const encoder = new TextEncoder();

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" }
  });
}

function getCookie(request, name) {
  const cookies = request.headers.get("Cookie") || "";
  const item = cookies.split(";").map(x => x.trim())
    .find(x => x.startsWith(name + "="));

  return item ? item.slice(name.length + 1) : null;
}

async function isAdmin(request, env) {
  if (!env.ADMIN_PASSWORD) return false;

  const token = getCookie(request, "zino_admin");
  if (!token) return false;

  try {
    const parts = token.split(".");
    if (parts.length !== 2) return false;

    const issued = Number(parts[0]);
    const age = Date.now() - issued;

    if (!Number.isFinite(issued) || age < 0 || age > 43200000) {
      return false;
    }

    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(env.ADMIN_PASSWORD),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );

    const signature = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = signature.padEnd(Math.ceil(signature.length / 4) * 4, "=");
    const binary = Uint8Array.from(atob(padded), c => c.charCodeAt(0));

    return await crypto.subtle.verify(
      "HMAC",
      key,
      binary,
      encoder.encode(parts[0])
    );
  } catch {
    return false;
  }
}

async function requireAdmin(request, env) {
  if (!(await isAdmin(request, env))) {
    return json({
      success: false,
      error: "برای این عملیات باید وارد مدیریت شوید"
    }, 401);
  }
  return null;
}

// نمایش محصولات برای همه بازدیدکنندگان
export async function onRequestGet({ env }) {
  try {
    const { results } = await env.DB
      .prepare("SELECT * FROM products ORDER BY id DESC")
      .all();

    return json({ success: true, products: results });
  } catch (error) {
    return json({ success: false, error: error.message }, 500);
  }
}

// ثبت محصول فقط برای مدیر
export async function onRequestPost({ request, env }) {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;

  try {
    const data = await request.json();

    if (!data.name || !Number.isFinite(Number(data.price)) ||
        Number(data.price) < 0) {
      return json({
        success: false,
        error: "نام و قیمت معتبر الزامی است"
      }, 400);
    }

    const result = await env.DB.prepare(`
      INSERT INTO products
      (name, description, price, image_url, category, stock, colors)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).bind(
      String(data.name),
      String(data.description || ""),
      Number(data.price),
      String(data.image_url || ""),
      String(data.category || ""),
      Math.max(0, Number(data.stock) || 0),
      String(data.colors || "")
    ).run();

    return json({
      success: true,
      id: result.meta.last_row_id
    });
  } catch (error) {
    return json({ success: false, error: error.message }, 500);
  }
}

// ویرایش محصول فقط برای مدیر
export async function onRequestPut({ request, env }) {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;

  try {
    const data = await request.json();

    if (!data.id || !data.name ||
        !Number.isFinite(Number(data.price)) ||
        Number(data.price) < 0) {
      return json({
        success: false,
        error: "اطلاعات محصول معتبر نیست"
      }, 400);
    }

    const result = await env.DB.prepare(`
      UPDATE products SET
      name = ?, description = ?, price = ?,
      image_url = ?, category = ?, stock = ?, colors = ?
      WHERE id = ?
    `).bind(
      String(data.name),
      String(data.description || ""),
      Number(data.price),
      String(data.image_url || ""),
      String(data.category || ""),
      Math.max(0, Number(data.stock) || 0),
      String(data.colors || ""),
      Number(data.id)
    ).run();

    return json({
      success: true,
      changes: result.meta.changes
    });
  } catch (error) {
    return json({ success: false, error: error.message }, 500);
  }
}

// حذف محصول فقط برای مدیر
export async function onRequestDelete({ request, env }) {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;

  try {
    const data = await request.json();
    const id = Number(data.id);

    if (!Number.isInteger(id) || id <= 0) {
      return json({ success: false, error: "شناسه محصول معتبر نیست" }, 400);
    }

    const result = await env.DB.prepare(
      "DELETE FROM products WHERE id = ?"
    ).bind(id).run();

    return json({
      success: true,
      changes: result.meta.changes
    });
  } catch (error) {
    return json({ success: false, error: error.message }, 500);
  }
}
