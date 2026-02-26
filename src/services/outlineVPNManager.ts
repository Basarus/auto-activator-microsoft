// src/services/outlineVPNManager.ts
import { Logger } from "winston";
import fetch from "node-fetch";
import { exec } from "child_process";
import { promisify } from "util";
import * as fs from "fs";

const execAsync = promisify(exec);

export class OutlineVPNManager {
  private apiPort: number | null = null;
  private isConnected: boolean = false;
  private currentRegion: string | null = null;
  private accessKey: string | null = null;

  constructor(
    private logger: Logger,
    private vpnPath: string = "C:\\Program Files (x86)\\VanyaVPN\\VanyaVPN.exe",
    private apiKey?: string, // ssconf:// ключ
  ) {
    this.logger.info('Outline VPN Manager initialized');
  }

  /**
   * Инициализация - поиск API и получение ключей
   */
  async initialize(): Promise<boolean> {
    try {
      // Проверяем запущен ли Outline
      await this.ensureRunning();
      
      // Ищем API
      this.apiPort = await this.findAPI();
      if (!this.apiPort) {
        this.logger.error('❌ Could not find Outline API');
        return false;
      }
      
      // Получаем список ключей
      await this.loadAccessKeys();
      
      return true;
    } catch (error) {
      this.logger.error('Failed to initialize Outline:', error);
      return false;
    }
  }

  /**
   * Убеждаемся что Outline запущен
   */
  private async ensureRunning(): Promise<void> {
    try {
      const { stdout } = await execAsync('tasklist | findstr VanyaVPN.exe');
      if (stdout.includes('VanyaVPN.exe')) {
        this.logger.info('✅ Outline is already running');
        return;
      }
    } catch {}

    this.logger.info('🚀 Launching Outline VPN...');
    const { exec } = require("child_process");
    exec(`"${this.vpnPath}"`);
    
    // Ждем запуска
    await this.delay(10000);
  }

  /**
   * Поиск API порта
   */
  private async findAPI(): Promise<number | null> {
    this.logger.info('🔍 Searching for Outline API...');
    
    for (let port = 18080; port <= 18090; port++) {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/access-keys`, {
          timeout: 1000
        });
        
        if (response.ok) {
          this.logger.info(`✅ Found Outline API on port ${port}`);
          return port;
        }
      } catch {}
    }
    
    return null;
  }

  /**
   * Загрузка ключей доступа
   */
  private async loadAccessKeys(): Promise<void> {
    if (!this.apiPort) return;

    try {
      const response = await fetch(`http://127.0.0.1:${this.apiPort}/access-keys`);
      const data = await response.json();
      
      this.logger.info(`📋 Found ${data.accessKeys?.length || 0} access keys`);
      
      // Если есть ключи, берем первый
      if (data.accessKeys?.length > 0) {
        this.accessKey = data.accessKeys[0].id;
        this.logger.info(`Using access key: ${this.accessKey}`);
      }
    } catch (error) {
      this.logger.error('Failed to load access keys:', error);
    }
  }

  /**
   * Подключение к VPN
   */
  async connect(region: string): Promise<boolean> {
    try {
      this.logger.info(`📥 Requested region: "${region}"`);
      
      if (!this.apiPort) {
        const initialized = await this.initialize();
        if (!initialized) return false;
      }

      // В Outline нет прямого выбора региона через API
      // Но мы можем проверить текущее подключение
      
      const status = await this.getConnectionStatus();
      
      if (status.connected) {
        this.logger.info(`✅ Already connected to ${status.country}`);
        
        // Проверяем соответствует ли регион нужному
        if (status.country.toLowerCase().includes(region.toLowerCase())) {
          this.isConnected = true;
          this.currentRegion = region;
          return true;
        }
        
        // Если регион не тот, отключаемся
        this.logger.warn(`Connected to wrong region: ${status.country}, disconnecting...`);
        await this.disconnect();
      }

      // Включаем/выключаем VPN (переключаем)
      this.logger.info('🔄 Toggling VPN connection...');
      
      // Если есть ключ, пробуем переключить
      if (this.accessKey) {
        // Включаем VPN
        await fetch(`http://127.0.0.1:${this.apiPort}/access-keys/${this.accessKey}/`, {
          method: 'POST'
        });
      }

      // Ждем подключения
      await this.waitForConnection(region);
      
      return true;
      
    } catch (error) {
      this.logger.error(`❌ VPN connection failed:`, error);
      return false;
    }
  }

  /**
   * Получение статуса подключения
   */
  private async getConnectionStatus(): Promise<{ connected: boolean; country: string }> {
    try {
      const ipResponse = await fetch('http://ip-api.com/json');
      const ipData = await ipResponse.json();
      
      return {
        connected: !ipData.ip.startsWith('192.168.') && !ipData.ip.startsWith('10.'),
        country: ipData.country
      };
    } catch {
      return { connected: false, country: 'unknown' };
    }
  }

  /**
   * Ожидание подключения
   */
  private async waitForConnection(expectedRegion: string): Promise<void> {
    this.logger.info('Waiting for VPN connection...');
    
    const maxAttempts = 30;
    
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const ipResponse = await fetch('http://ip-api.com/json');
        const ipData = await ipResponse.json();
        
        this.logger.info(`Attempt ${attempt}/${maxAttempts}: IP=${ipData.ip}, Country=${ipData.country}`);
        
        // Проверяем что IP не локальный
        if (!ipData.ip.startsWith('192.168.') && !ipData.ip.startsWith('10.')) {
          this.isConnected = true;
          this.currentRegion = ipData.country;
          
          if (ipData.country.toLowerCase().includes(expectedRegion.toLowerCase())) {
            this.logger.info(`✅ Connected to correct region: ${ipData.country}`);
          } else {
            this.logger.warn(`⚠️ Connected to ${ipData.country}, but expected ${expectedRegion}`);
          }
          
          return;
        }
      } catch (error) {
        this.logger.debug(`IP check failed: ${error}`);
      }
      
      await this.delay(2000);
    }
    
    throw new Error('VPN connection timeout');
  }

  /**
   * Отключение от VPN
   */
  async disconnect(): Promise<void> {
    try {
      this.logger.info("🔌 Disconnecting from Outline...");
      
      if (this.apiPort && this.accessKey) {
        // Отключаем VPN
        await fetch(`http://127.0.0.1:${this.apiPort}/access-keys/${this.accessKey}/`, {
          method: 'DELETE'
        }).catch(() => {});
      }
      
      this.isConnected = false;
      this.currentRegion = null;
      this.logger.info("✅ VPN disconnected");
      
    } catch (error) {
      this.logger.error("Error disconnecting:", error);
    }
  }

  /**
   * Получение доступных серверов
   */
  async getAvailableRegions(): Promise<string[]> {
    // Outline не предоставляет список серверов через API
    return [
      'Singapore', 'United States', 'United Kingdom', 'Germany',
      'France', 'Japan', 'Australia', 'Netherlands'
    ];
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}