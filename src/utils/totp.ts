import * as OTPAuth from "otpauth";

/**
 * Генерация TOTP кода из секрета
 * @param secret - секретный ключ в base32
 * @returns 6-значный код
 */
export function generateTOTP(secret: string): string {
  try {
    const totp = new OTPAuth.TOTP({
      secret: OTPAuth.Secret.fromBase32(secret),
      digits: 6,
      period: 30,
    });

    return totp.generate();
  } catch (error) {
    throw new Error(`Failed to generate TOTP: ${error}`);
  }
}

/**
 * Проверка валидности TOTP кода
 * @param secret - секретный ключ
 * @param token - введенный код
 * @returns boolean
 */
export function verifyTOTP(secret: string, token: string): boolean {
  try {
    const totp = new OTPAuth.TOTP({
      secret: OTPAuth.Secret.fromBase32(secret),
      digits: 6,
      period: 30,
    });

    return totp.validate({ token }) === 0;
  } catch {
    return false;
  }
}
