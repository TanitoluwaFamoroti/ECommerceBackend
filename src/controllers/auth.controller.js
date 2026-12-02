// server/src/controllers/auth.controller.js
import * as authService from '../services/auth.service.js';
import { TOKEN_TTL_SECONDS } from '../services/auth.service.js';

const COOKIE_NAME = 'token';

// Setting and clearing must use the same options or the browser won't remove it
const cookieOptions = () => ({
  httpOnly: true, // not readable from JavaScript, which limits XSS damage
  secure: process.env.NODE_ENV === 'production', // HTTPS only in production
  sameSite: 'lax',
  path: '/',
});

const sendToken = (res, token) => {
  res.cookie(COOKIE_NAME, token, {
    ...cookieOptions(),
    maxAge: TOKEN_TTL_SECONDS * 1000,
  });
};

export const register = async (req, res) => {
  const { name, email, password } = req.body;
  const { user, token } = await authService.register({ name, email, password });

  sendToken(res, token);
  res.status(201).json({ user });
};

export const login = async (req, res) => {
  const { email, password } = req.body;
  const { user, token } = await authService.login(email, password);

  sendToken(res, token);
  res.json({ user });
};

export const logout = async (req, res) => {
  res.clearCookie(COOKIE_NAME, cookieOptions());
  res.status(204).send();
};

export const me = async (req, res) => {
  const user = await authService.getCurrentUser(req.user.id);
  res.json({ user });
};