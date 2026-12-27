import request from 'supertest';

// Explicitly select all fixture rows before submitting an order.
export async function fixtureSelection(app, token) {
  const cart = await request(app).get('/api/v1/cart').auth(token, { type: 'bearer' }).expect(200);
  return cart.body.items.map((item) => item.cartItemId);
}
