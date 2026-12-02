// server/src/controllers/order.controller.js
import * as orderService from '../services/order.service.js';

export const create = async (req, res) => {
  const order = await orderService.createOrder({
    userId: req.user.id, // set by requireAuth, never taken from the body
    items: req.body.items,
    shippingAddress: req.body.shippingAddress,
  });
  res.status(201).json({ order });
};

export const listMine = async (req, res) => {
  const result = await orderService.listOrdersForUser(req.user.id, req.query);
  res.json(result);
};

export const getOne = async (req, res) => {
  const order = await orderService.getOrderForUser(req.params.id, req.user);
  res.json({ order });
};

export const cancel = async (req, res) => {
  const order = await orderService.cancelOrder(req.params.id, req.user);
  res.json({ order });
};

// Admin
export const listAll = async (req, res) => {
  const result = await orderService.listAllOrders(req.query);
  res.json(result);
};

export const updateStatus = async (req, res) => {
  const order = await orderService.updateOrderStatus(req.params.id, req.body.status);
  res.json({ order });
};