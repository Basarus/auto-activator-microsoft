/**
 * Интерфейс аккаунта Microsoft
 */
export interface MicrosoftAccount {
  email: string;
  password: string;
  key: string;
  totpSecret?: string; // Секретный ключ для 2FA (если есть)
  proxy?: string;      // Прокси для этого аккаунта
}

/**
 * Результат обработки аккаунта
 */
export interface AccountResult {
  email: string;
  key: string;
  success: boolean;
  timestamp: Date;
  error?: string;
  details?: {
    activationTime?: number;
    productName?: string;
    region?: string;      // Добавляем регион
  };
}

/**
 * Конфигурация приложения
 */
export interface AppConfig {
  maxConcurrent: number;
  headless: boolean;
  timeout: number;
  retryCount: number;
  retryDelay: number;
  proxyEnabled: boolean;
  proxyListPath?: string;
  logLevel: string;
  logFile: string;
}

/**
 * Статус аккаунта в процессе обработки
 */
export enum AccountStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  SUCCESS = 'success',
  FAILED = 'failed',
  RETRY = 'retry'
}

export interface MicrosoftAccount {
  email: string;
  password: string;
  key: string;
  totpSecret?: string;
  proxy?: string;
  region?: string;
  vanyaVpnKey?: string; // Ключ для Дяди Вани (ssconf://...)
}

export interface AppConfig {
  maxConcurrent: number;
  headless: boolean;
  timeout: number;
  retryCount: number;
  retryDelay: number;
  proxyEnabled: boolean;
  proxyListPath?: string;
  vpnEnabled: boolean;
  vpnType: 'vanya' | 'nordvpn' | 'expressvpn' | 'custom';
  vanyaVpnKey?: string; // Глобальный ключ для Дяди Вани
  vanyaVpnPath?: string; // Путь к CLI если есть
  vanyaUseApi: boolean; // Использовать API или Shadowsocks
  logLevel: string;
  logFile: string;
}