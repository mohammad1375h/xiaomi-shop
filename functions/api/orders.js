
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
    const padded = signature.padEnd(
      Math.ceil(signature.length / 4) * 4, "="
    );
    const binary = Uint8Array.from(atob(padded), c => c.charCodeAt(0));

    return await crypto.subtle.verify(
      "HMAC", key, binary, encoder.encode(parts[0])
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

// ثبت سفارش مشتری
export async function onRequestPost({ request, env }) {
  try {
    const data = await request.json();

    const customerName = String(data.customer_name || "").trim();
    const phone = String(data.phone || "").trim();
    const address = String(data.address || "").trim();
    const description = String(data.description || "").trim();

    if (!customerName || !phone || !address) {
      return json({
        success: false,
        error: "نام، شماره موبایل و آدرس الزامی است"
      }, 400);
    }

    if (!Array.isArray(data.items) || data.items.length === 0) {
      return json({
        success: false,
        error: "سبد خرید خالی است"
      }, 400);
    }

    if (customerName.length > 120 ||
        phone.length > 30 ||
        address.length > 1000 ||
        description.length > 1000 ||
        data.items.length > 50) {
      return json({
        success: false,
        error: "اطلاعات سفارش بیش از حد مجاز است"
      }, 400);
    }

    const items = [];
    let totalPrice = 0;

    for (const item of data.items) {
      const id = Number(item.id);
      const qty = Number(item.qty);

      if (!Number.isInteger(id) || id <= 0 ||
          !Number.isInteger(qty) || qty <= 0 || qty > 100) {
        return json({
          success: false,
          error: "اطلاعات محصولات سفارش معتبر نیست"
        }, 400);
      }

      const product = await env.DB.prepare(
        "SELECT id, name, price, stock FROM products WHERE id = ?"
      ).bind(id).first();

      if (!product) {
        return json({
          success: false,
          error: "یکی از محصولات دیگر موجود نیست"
        }, 400);
      }

      if (Number(product.stock || 0) < qty) {
        return json({
          success: false,
          error: "موجودی محصول " + product.name + " کافی نیست"
        }, 400);
      }

      const price = Number(product.price);
      totalPrice += price * qty;

      items.push({
        id: product.id,
        name: product.name,
        price,
        qty
      });
    }

    if (!Number.isSafeInteger(totalPrice) || totalPrice <= 0) {
      return json({
        success: false,
        error: "مبلغ سفارش معتبر نیست"
      }, 400);
    }

    const result = await env.DB.prepare(`
      INSERT INTO orders
      (customer_name, phone, address, description,
       items, total_price, status, payment_status)
      VALUES (?, ?, ?, ?, ?, ?, 'pending', 'unpaid')
    `).bind(
      customerName,
      phone,
      address,
      description,
      JSON.stringify(items),
      totalPrice
    ).run();

    return json({
      success: true,
      order_id: result.meta.last_row_id,
      message: "سفارش شما با موفقیت ثبت شد"
    }, 201);

  } catch (error) {
    return json({
      success: false,
      error: "خطا در ثبت سفارش"
    }, 500);
  }
}

// ثبت نتیجه پرداخت آزمایشی مشتری
export async function onRequestPatch({ request, env }) {
  try {
    const data = await request.json();

    const id = Number(data.order_id);
    const phone = String(data.phone || "").trim();
    const paymentStatus = String(data.payment_status || "");

    if (!Number.isInteger(id) || id <= 0 ||
        !phone || phone.length > 30 ||
        !["paid", "failed"].includes(paymentStatus)) {
      return json({
        success: false,
        error: "اطلاعات پرداخت معتبر نیست"
      }, 400);
    }

    const order = await env.DB.prepare(`
      SELECT id, phone, payment_status
      FROM orders
      WHERE id = ?
    `).bind(id).first();

    if (!order || order.phone !== phone) {
      return json({
        success: false,
        error: "سفارش یا شماره موبایل صحیح نیست"
      }, 404);
    }

    if (order.payment_status === "paid") {
      return json({
        success: false,
        error: "این سفارش قبلاً پرداخت شده است"
      }, 400);
    }

    const result = await env.DB.prepare(`
      UPDATE orders
      SET payment_status = ?
      WHERE id = ?
      AND phone = ?
      AND payment_status IN ('unpaid', 'failed')
    `).bind(paymentStatus, id, phone).run();

    if (!result.meta.changes) {
      return json({
        success: false,
        error: "ثبت نتیجه پرداخت انجام نشد"
      }, 400);
    }

    return json({
      success: true,
      order_id: id,
      payment_status: paymentStatus,
      message: paymentStatus === "paid"
        ? "پرداخت آزمایشی موفق ثبت شد"
        : "پرداخت آزمایشی ناموفق ثبت شد"
    });

  } catch (error) {
    return json({
      success: false,
      error: "خطا در ثبت نتیجه پرداخت"
    }, 500);
  }
}

// نمایش سفارش‌ها فقط برای مدیر
export async function onRequestGet({ request, env }) {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;

  try {
    const { results } = await env.DB.prepare(
      "SELECT * FROM orders ORDER BY id DESC"
    ).all();

    return json({
      success: true,
      orders: results
    });
  } catch (error) {
    return json({
      success: false,
      error: "خطا در دریافت سفارش‌ها"
    }, 500);
  }
}

// تغییر وضعیت سفارش فقط برای مدیر
export async function onRequestPut({ request, env }) {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;

  try {
    const data = await request.json();
    const id = Number(data.id);
    const status = String(data.status || "");

    const allowed = [
      "pending",
      "confirmed",
      "shipped",
      "cancelled"
    ];

    if (!Number.isInteger(id) || id <= 0 ||
        !allowed.includes(status)) {
      return json({
        success: false,
        error: "اطلاعات وضعیت سفارش معتبر نیست"
      }, 400);
    }

    const result = await env.DB.prepare(
      "UPDATE orders SET status = ? WHERE id = ?"
    ).bind(status, id).run();

    return json({
      success: true,
      changes: result.meta.changes
    });
  } catch (error) {
    return json({
      success: false,
      error: "خطا در تغییر وضعیت سفارش"
    }, 500);
  }
}
