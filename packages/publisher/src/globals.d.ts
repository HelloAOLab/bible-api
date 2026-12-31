/**
 * drizzle-zod's types check whether a column has this type. Without it, the type of almost every column would be `any`.
 * Workers don't have the value, so there is none here.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
interface Buffer extends Uint8Array {}
