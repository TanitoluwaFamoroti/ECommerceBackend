// server/src/services/auth.service.js
import jwt from 'jsonwebtoken';
import User, { ROLES } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';

// Token lifetime: the controller uses the same value for the cookie's maxAge
export const TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

export const signToken = (userId) =>
  jwt.sign({ sub: userId.toString() }, process.env.JWT_SECRET, {
    expiresIn: TOKEN_TTL_SECONDS,
  });

/**
 * Create a customer account and log them in.
 * Role is always CUSTOMER here, whatever the client sends.
 */
export const register = async ({ name, email, password }) => {
  try {
    const user = await User.create({
      name,
      email,
      password,
      role: ROLES.CUSTOMER,
    });

    return { user, token: signToken(user._id) };
  } catch (err) {
    if (err.code === 11000) {
      throw new ApiError(409, 'An account with this email already exists');
    }
    throw err;
  }
};

/**
 * Verify credentials. The same generic message is used for "no such user"
 * and "wrong password" so attackers can't discover which emails are registered.
 */
export const login = async (email, password) => {
  const user = await User.findByEmailWithPassword(email);

  const passwordOk = user ? await user.comparePassword(password) : false;
  if (!user || !passwordOk) {
    throw new ApiError(401, 'Invalid email or password');
  }

  if (!user.isActive) {
    throw new ApiError(403, 'This account has been disabled');
  }

  // updateOne avoids triggering the save hook (and re-validating the password)
  await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });

  return { user, token: signToken(user._id) };
};

export const getCurrentUser = async (userId) => {
  const user = await User.findById(userId);
  if (!user) throw new ApiError(404, 'User not found');
  return user;
};