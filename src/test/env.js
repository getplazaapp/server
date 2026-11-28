// Tests read and set config through process.env, the same object the
// server sees through $env/dynamic/private in production.
export const env = process.env;
