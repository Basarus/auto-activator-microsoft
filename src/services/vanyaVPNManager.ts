import { Logger } from "winston";
import { exec } from "child_process";
import { promisify } from "util";
import fetch from "node-fetch";
import * as fs from "fs";
import * as path from "path";

const execAsync = promisify(exec);

export class VanyaVPNManager {
  private currentRegion: string | null = null;
  private isConnected: boolean = false;
  private vpnProcess: any = null;
  private configDir: string;

  // Карта регионов для Дяди Вани
  private readonly regionMap: {
    [key: string]: { code: string; name: string };
  } = {
    // Сингапур и Азия
    singapore: { code: "sg", name: "Singapore" },
    "singapore ": { code: "sg", name: "Singapore" },
    Singapore: { code: "sg", name: "Singapore" },
    sg: { code: "sg", name: "Singapore" },

    // США
    us: { code: "us", name: "United States" },
    usa: { code: "us", name: "United States" },
    "united states": { code: "us", name: "United States" },

    // Великобритания
    uk: { code: "uk", name: "United Kingdom" },
    "united kingdom": { code: "uk", name: "United Kingdom" },
    gb: { code: "uk", name: "United Kingdom" },

    // Европа
    germany: { code: "de", name: "Germany" },
    de: { code: "de", name: "Germany" },
    france: { code: "fr", name: "France" },
    fr: { code: "fr", name: "France" },
    netherlands: { code: "nl", name: "Netherlands" },
    nl: { code: "nl", name: "Netherlands" },

    // Азия
    japan: { code: "jp", name: "Japan" },
    jp: { code: "jp", name: "Japan" },
    "south korea": { code: "kr", name: "South Korea" },
    kr: { code: "kr", name: "South Korea" },

    // Австралия
    australia: { code: "au", name: "Australia" },
    au: { code: "au", name: "Australia" },

    // Россия (на всякий случай)
    russia: { code: "ru", name: "Russia" },
    ru: { code: "ru", name: "Russia" },
  };

  constructor(
    private logger: Logger,
    private apiKey?: string,
    private vpnPath: string = "C:\\Program Files (x86)\\VanyaVPN\\VanyaVPN.exe",
    private useApi: boolean = false,
  ) {
    this.configDir = path.join(process.cwd(), "vpn-configs");
    if (!fs.existsSync(this.configDir)) {
      fs.mkdirSync(this.configDir, { recursive: true });
    }

    this.vpnPath = this.vpnPath.replace(/^"|"$/g, "");
    this.logger.info(`Vanya VPN path: ${this.vpnPath}`);

    if (!fs.existsSync(this.vpnPath)) {
      this.logger.warn(`⚠️ Vanya VPN executable not found at: ${this.vpnPath}`);
      this.logger.warn("Will use Shadowsocks mode instead");
    } else {
      this.logger.info("✅ Vanya VPN executable found");
    }
  }

  /**
   * Подключение к VPN в указанном регионе
   */
  async connect(region: string): Promise<boolean> {
    try {
      this.logger.info(`📥 Received region to connect: "${region}"`);

      if (!region || region === "undefined" || region === "null") {
        this.logger.error("❌ Invalid region provided");
        return false;
      }

      const cleanRegion = region.replace(/[^\w\s]/g, "").trim();
      this.logger.info(`🧹 Cleaned region: "${cleanRegion}"`);

      const regionInfo = this.getRegionInfo(cleanRegion);
      if (!regionInfo) {
        this.logger.error(`❌ No region mapping found for: ${cleanRegion}`);
        return false;
      }

      this.logger.info(
        `🌍 Region info: ${regionInfo.name} (${regionInfo.code})`,
      );

      // Завершаем текущее подключение если оно есть
      if (this.isConnected) {
        await this.disconnect();
      }

      this.logger.info(`🔄 Connecting Vanya VPN to ${regionInfo.name}...`);

      // Пытаемся подключиться через CLI
      const cliSuccess = await this.connectViaCLI(regionInfo.code);

      if (!cliSuccess) {
        this.logger.warn("CLI connection failed, trying Shadowsocks...");
        await this.connectViaShadowsocks(regionInfo.code);
      }

      // Проверяем подключение и ждем смены IP
      const ipChanged = await this.waitForIPChange(regionInfo.code);

      if (!ipChanged) {
        this.logger.error("❌ Failed to change IP to target region");
        return false;
      }

      // Проверяем итоговый IP
      const ipInfo = await this.checkIP();
      this.logger.info(
        `✅ VPN connected to ${regionInfo.name}. Current IP: ${ipInfo.ip}, Country: ${ipInfo.country}`,
      );

      this.isConnected = true;
      this.currentRegion = regionInfo.name;

      return true;
    } catch (error) {
      this.logger.error(
        `❌ Vanya VPN connection failed for "${region}":`,
        error,
      );
      return false;
    }
  }

  /**
   * Получение информации о регионе
   */
  private getRegionInfo(region: string): { code: string; name: string } | null {
    const lowerRegion = region.toLowerCase().trim();

    // Прямое соответствие
    if (this.regionMap[lowerRegion]) {
      return this.regionMap[lowerRegion];
    }

    // Проверяем частичное совпадение
    for (const [key, value] of Object.entries(this.regionMap)) {
      if (lowerRegion.includes(key) || key.includes(lowerRegion)) {
        this.logger.debug(`Found partial match: ${key} -> ${value.name}`);
        return value;
      }
    }

    return null;
  }

  /**
   * Подключение через CLI
   */
  private async connectViaCLI(regionCode: string): Promise<boolean> {
    try {
      if (!fs.existsSync(this.vpnPath)) {
        this.logger.warn("Vanya VPN CLI not found");
        return false;
      }

      this.logger.info(`Connecting via CLI to ${regionCode}...`);

      // Для Vanya VPN, возможно, нужно сначала отключиться
      try {
        await execAsync(`"${this.vpnPath}" disconnect`);
      } catch {}

      await this.delay(2000);

      // Подключаемся к нужному региону
      await execAsync(`"${this.vpnPath}" connect ${regionCode}`);

      this.logger.info(`CLI connect command executed for ${regionCode}`);
      return true;
    } catch (error) {
      this.logger.error("CLI connection failed:", error);
      return false;
    }
  }

  /**
   * Подключение через Shadowsocks
   */
  private async connectViaShadowsocks(regionCode: string): Promise<void> {
    this.logger.info(`Starting Shadowsocks client for region ${regionCode}...`);

    // Завершаем предыдущий процесс если есть
    if (this.vpnProcess) {
      this.vpnProcess.kill();
      this.vpnProcess = null;
    }

    const configFile = path.join(this.configDir, `config-${regionCode}.json`);

    // Здесь должны быть реальные серверы для каждого региона
    const servers: { [key: string]: string } = {
      sg: "sg.socks.vanyavpn.co",
      us: "us.socks.vanyavpn.co",
      uk: "uk.socks.vanyavpn.co",
      de: "de.socks.vanyavpn.co",
      fr: "fr.socks.vanyavpn.co",
      jp: "jp.socks.vanyavpn.co",
      au: "au.socks.vanyavpn.co",
      ru: "ru.socks.vanyavpn.co",
    };

    const ssConfig = {
      server: servers[regionCode] || `${regionCode}.socks.vanyavpn.co`,
      server_port: 443,
      password: this.apiKey?.replace("ssconf://", ""),
      method: "chacha20-ietf-poly1305",
      local_address: "127.0.0.1",
      local_port: 1080,
    };

    fs.writeFileSync(configFile, JSON.stringify(ssConfig, null, 2));
    this.logger.info(`Shadowsocks config saved to ${configFile}`);

    // Запускаем shadowsocks клиент
    const { exec } = require("child_process");
    this.vpnProcess = exec(`ss-local -c "${configFile}"`);

    this.logger.info(`Shadowsocks client started for region ${regionCode}`);

    // Настраиваем системный прокси
    if (process.platform === "win32") {
      await execAsync(
        'reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings" /v ProxyEnable /t REG_DWORD /d 1 /f',
      );
      await execAsync(
        'reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings" /v ProxyServer /t REG_SZ /d "127.0.0.1:1080" /f',
      );
      this.logger.info("System proxy configured");
    }
  }

  /**
   * Ожидание смены IP на целевой регион
   */
  private async waitForIPChange(targetRegion: string): Promise<boolean> {
    this.logger.info(`Waiting for IP to change to ${targetRegion}...`);

    const maxAttempts = 15;
    const targetCountry = this.getCountryName(targetRegion);

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const ipInfo = await this.checkIP();
        this.logger.info(
          `Attempt ${attempt}/${maxAttempts}: IP=${ipInfo.ip}, Country=${ipInfo.country}`,
        );

        // Проверяем что IP изменился и страна соответствует
        if (
          ipInfo.country.toLowerCase().includes(targetCountry.toLowerCase())
        ) {
          this.logger.info(`✅ IP successfully changed to ${targetCountry}`);
          return true;
        }

        // Если IP не изменился и это не локальный адрес
        if (!ipInfo.ip.startsWith("192.168.") && !ipInfo.ip.startsWith("10.")) {
          this.logger.debug(`Current IP: ${ipInfo.ip} (${ipInfo.country})`);
        }
      } catch (error) {
        this.logger.debug(`IP check failed: ${error}`);
      }

      await this.delay(2000);
    }

    this.logger.warn(`IP did not change to target region ${targetRegion}`);
    return false;
  }

  /**
   * Получение названия страны по коду региона
   */
  private getCountryName(regionCode: string): string {
    const countryMap: { [key: string]: string } = {
      sg: "Singapore",
      us: "United States",
      uk: "United Kingdom",
      de: "Germany",
      fr: "France",
      jp: "Japan",
      au: "Australia",
      ru: "Russia",
      kr: "South Korea",
      nl: "Netherlands",
    };

    return countryMap[regionCode] || regionCode;
  }

  /**
   * Проверка запущен ли процесс VanyaVPN
   */
  private async checkProcess(): Promise<boolean> {
    try {
      const { stdout } = await execAsync("tasklist | findstr VanyaVPN.exe");
      return stdout.includes("VanyaVPN.exe");
    } catch {
      return false;
    }
  }

  /**
   * Отключение от VPN
   */
  async disconnect(): Promise<void> {
    try {
      this.logger.info("🔌 Disconnecting from Vanya VPN...");

      if (this.vpnProcess) {
        this.vpnProcess.kill();
        this.vpnProcess = null;
      }

      // Отключаем системный прокси
      if (process.platform === "win32") {
        await execAsync(
          'reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings" /v ProxyEnable /t REG_DWORD /d 0 /f',
        );
      }

      // Пробуем отключиться через CLI
      try {
        if (fs.existsSync(this.vpnPath)) {
          await execAsync(`"${this.vpnPath}" disconnect`);
        }
      } catch {}

      this.isConnected = false;
      this.currentRegion = null;
      this.logger.info("✅ Vanya VPN disconnected");

      await this.delay(2000);
    } catch (error) {
      this.logger.error("Error disconnecting Vanya VPN:", error);
    }
  }

  /**
   * Проверка текущего IP
   */
  private async checkIP(): Promise<{ ip: string; country: string }> {
    try {
      const response = await fetch("http://ip-api.com/json");
      const data = await response.json();
      return {
        ip: data.query,
        country: data.country,
      };
    } catch (error) {
      this.logger.error("Failed to check IP:", error);
      return { ip: "unknown", country: "unknown" };
    }
  }

  /**
   * Задержка
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Получение статуса VPN
   */
  async getStatus(): Promise<{
    connected: boolean;
    region: string | null;
    ip?: string;
    country?: string;
  }> {
    if (!this.isConnected) {
      return { connected: false, region: null };
    }

    const ipInfo = await this.checkIP();
    return {
      connected: this.isConnected,
      region: this.currentRegion,
      ip: ipInfo.ip,
      country: ipInfo.country,
    };
  }
}
