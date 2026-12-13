import { Prisma } from "@prisma/client";

/** Violação de chave única (ex.: e-mail/CPF cadastrados ao mesmo tempo por duas requisições). */
export const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
