
function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" }
  });
}

// پیگیری سفارش با شماره سفارش و شماره موبایل
export async function onRequestPost({ request, env }) {
  try {
    const data = await request.json();

    const id = Number(data.order_id);
    const phone = String(data.phone || "").trim();

    if (!Number.isInteger(id) || id <= 0 ||
        !phone || phone.length > 30) {
      return json({
        success: false,
        error: "شماره سفارش یا موبایل معتبر نیست."
      }, 400);
    }

    const order = await env.DB.prepare(`
      SELECT id, phone, items, total_price, status, created_at
      FROM orders
      WHERE id = ? AND phone = ?
      LIMIT 1
    `).bind(id, phone).first();

    if (!order) {
      return json({
        success: false,
        error: "سفارشی با این شماره سفارش و موبایل پیدا نشد."
      }, 404);
    }

    let items = [];

    try {
      items = JSON.parse(order.items || "[]");
      if (!Array.isArray(items)) items = [];
    } catch {
      items = [];
    }

    return json({
      success: true,
      order: {
        id: order.id,
        items,
        total_price: order.total_price,
        status: order.status,
        created_at: order.created_at
      }
    });

  } catch (error) {
    return json({
      success: false,
      error: "خطا در پیگیری سفارش. دوباره تلاش کنید."
    }, 500);
  }
}
