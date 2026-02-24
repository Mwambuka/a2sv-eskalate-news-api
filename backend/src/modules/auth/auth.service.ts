import argon2 from "argon2";
import jwt from "jsonwebtoken";
import { prisma } from "../../db/prisma.js";
import { env } from "../../config/env.js";
import { AppError } from "../../common/app-error.js";
import type { SignupInput, LoginInput } from "./auth.validation.js";

const ROLE_MAP = { author: "AUTHOR", reader: "READER" } as const;

export async function signup(data: SignupInput) {
  const existing = await prisma.user.findUnique({ where: { email: data.email } });
  if (existing) {
    throw new AppError(409, "Conflict", ["Email already exists"]);
  }

  const passwordHash = await argon2.hash(data.password);
  const role = ROLE_MAP[data.role];

  return prisma.user.create({
    data: { name: data.name, email: data.email, passwordHash, role },
    select: { id: true, name: true, email: true, role: true, createdAt: true },
  });
}

export async function login(data: LoginInput) {
  const user = await prisma.user.findUnique({ where: { email: data.email } });
  if (!user) {
    throw new AppError(401, "Invalid credentials", ["Invalid email or password"]);
  }

  const valid = await argon2.verify(user.passwordHash, data.password);
  if (!valid) {
    throw new AppError(401, "Invalid credentials", ["Invalid email or password"]);
  }

  const token = jwt.sign({ sub: user.id, role: user.role }, env.JWT_SECRET, {
    // @types/jsonwebtoken brands expiresIn as ms.StringValue; cast through unknown
    // to accept env strings like "7d" — runtime behaviour is unchanged
    expiresIn: env.JWT_EXPIRES_IN as unknown as number,
  });

  return {
    token,
    user: { id: user.id, name: user.name, email: user.email, role: user.role, createdAt: user.createdAt },
  };
}
