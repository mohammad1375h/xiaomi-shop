
export async function onRequestGet({ env }) {
  try {
    const { results } = await env.DB
      .prepare("SELECT * FROM products ORDER BY id DESC")
      .all();

    return Response.json({
      success: true,
      products: results
    });
  } catch (error) {
    return Response.json({
      success: false,
      error: error.message
    }, { status: 500 });
  }
}

export async function onRequestPost({ request, env }) {
  try {
    const data = await request.json();

    if (!data.name || data.price === undefined) {
      return Response.json({
        success: false,
        error: "نام و قیمت محصول الزامی است"
      }, { status: 400 });
    }

    const result = await env.DB.prepare(`
      INSERT INTO products
      (name, description, price, image_url, category, stock, colors)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).bind(
      data.name,
      data.description || "",
      Number(data.price),
      data.image_url || "",
      data.category || "",
      Number(data.stock || 0),
      data.colors || ""
    ).run();

    return Response.json({
      success: true,
      id: result.meta.last_row_id
    });
  } catch (error) {
    return Response.json({
      success: false,
      error: error.message
    }, { status: 500 });
  }
}
