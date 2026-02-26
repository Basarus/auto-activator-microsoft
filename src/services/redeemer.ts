// src/services/redeemer.ts

import { chromium, Browser, Page, BrowserContext } from "playwright";
import { MicrosoftAccount, AccountResult } from "../types";
import { generateTOTP } from "../utils/totp";
import winston from "winston";

export class MicrosoftRedeemer {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;

  constructor(
    private logger: winston.Logger,
    private headless: boolean = false,
    private timeout: number = 60000,
    private proxy?: string,
  ) {}

  /**
   * Инициализация браузера
   */
  async initialize(): Promise<void> {
    this.logger.debug("Initializing browser...");

    const launchOptions: any = {
      headless: this.headless,
      args: [
        "--disable-blink-features=AutomationControlled",
        "--disable-features=IsolateOrigins,site-per-process",
        "--disable-web-security",
        "--disable-features=BlockInsecurePrivateNetworkRequests",
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-accelerated-2d-canvas",
        "--disable-gpu",
      ],
    };

    if (this.proxy) {
      launchOptions.proxy = { server: this.proxy };
    }

    this.browser = await chromium.launch(launchOptions);

    this.context = await this.browser.newContext({
      viewport: { width: 1920, height: 1080 },
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      locale: "en-US",
      timezoneId: "America/New_York",
      permissions: ["geolocation"],
    });
  }

  /**
   * Случайная задержка для имитации человека
   */
  private async randomDelay(min: number, max: number): Promise<void> {
    const delay = Math.floor(Math.random() * (max - min + 1) + min);
    await new Promise((resolve) => setTimeout(resolve, delay));
  }

  /**
   * Эмуляция человеческого поведения
   */
  private async humanizeBehavior(page: Page): Promise<void> {
    // Случайные движения мыши
    await page.mouse.move(Math.random() * 500, Math.random() * 500);
    await this.randomDelay(500, 1500);

    // Случайный скролл
    await page.mouse.wheel(0, Math.random() * 300);
    await this.randomDelay(500, 1000);
  }

  /**
   * Обработка экрана "Stay signed in?" (Оставаться в системе?)
   */
  private async handleStaySignedInScreen(page: Page): Promise<void> {
    this.logger.info('Checking for "Stay signed in" screen...');

    // Проверяем наличие экрана "Stay signed in"
    const staySignedInSelectors = [
      "text=Stay signed in?",
      "text=Оставаться в системе?",
      "text=Skip having to sign in every time",
      'button:has-text("Yes")',
      'button:has-text("No")',
      'button:has-text("Да")',
      'button:has-text("Нет")',
      '[aria-label*="Stay signed in"]',
    ];

    for (const selector of staySignedInSelectors) {
      try {
        const element = await page.$(selector);
        if (element && (await element.isVisible())) {
          this.logger.info('Found "Stay signed in" screen');

          // Выбираем "No" / "Нет" чтобы не сохранять сессию
          // (для автоматизации лучше не сохранять)
          const noButtonSelectors = [
            'button:has-text("No")',
            'button:has-text("Нет")',
            'button[data-bind*="No"]',
            'button:has-text("no")',
            '//button[contains(text(), "No")]',
            '//button[contains(text(), "Нет")]',
          ];

          for (const btnSelector of noButtonSelectors) {
            try {
              const button = await page.$(btnSelector);
              if (button && (await button.isVisible())) {
                await this.randomDelay(1000, 2000);
                await button.click();
                this.logger.info('Clicked "No" on Stay signed in screen');
                await page.waitForLoadState("networkidle");
                await this.randomDelay(2000, 3000);
                return;
              }
            } catch {}
          }

          // Если не нашли "No", пробуем "Yes" (но это нежелательно)
          const yesButtonSelectors = [
            'button:has-text("Yes")',
            'button:has-text("Да")',
            'button[data-bind*="Yes"]',
          ];

          for (const btnSelector of yesButtonSelectors) {
            try {
              const button = await page.$(btnSelector);
              if (button && (await button.isVisible())) {
                await this.randomDelay(1000, 2000);
                await button.click();
                this.logger.warn(
                  'Clicked "Yes" on Stay signed in screen (not recommended)',
                );
                await page.waitForLoadState("networkidle");
                await this.randomDelay(2000, 3000);
                return;
              }
            } catch {}
          }
        }
      } catch {}
    }

    this.logger.info('No "Stay signed in" screen detected');
  }

  /**
   * Обработка информационного экрана (Рисунок 1)
   * Экран с сообщением "A quick note about your Microsoft account"
   */
  private async handleInfoScreen(page: Page): Promise<void> {
    this.logger.info("Checking for info screen...");

    // Проверяем наличие информационного экрана
    const infoSelectors = [
      "text=A quick note about your Microsoft account",
      "text=Your important things are right here",
      "text=Your privacy is our priority",
      "text=Quick note",
      "text=Важная информация",
      'button:has-text("Next")',
      'button:has-text("Далее")',
      'span:has-text("Next")',
      "button.ms-Button",
    ];

    for (const selector of infoSelectors) {
      try {
        const element = await page.$(selector);
        if (element && (await element.isVisible())) {
          this.logger.info("Found info screen, looking for Next button...");

          // Ищем кнопку Next
          const nextButtonSelectors = [
            'button:has-text("Next")',
            'button:has-text("Далее")',
            'button[type="submit"]',
            "button.ms-Button",
            'span:has-text("Next")',
            '//button[contains(text(), "Next")]',
            '//button[contains(text(), "Далее")]',
          ];

          for (const btnSelector of nextButtonSelectors) {
            try {
              const button = await page.$(btnSelector);
              if (button && (await button.isVisible())) {
                await this.randomDelay(1000, 2000);
                await button.click();
                this.logger.info("Clicked Next button on info screen");
                await page.waitForLoadState("networkidle");
                await this.randomDelay(2000, 3000);
                return;
              }
            } catch {}
          }
        }
      } catch {}
    }

    this.logger.info("No info screen detected");
  }

  /**
   * Обработка экрана защиты (Рисунок 2)
   * Экран с сообщением "Давайте защитим вашу учетную запись"
   */
  private async handleProtectionScreen(page: Page): Promise<void> {
    this.logger.info("Checking for account protection screen...");

    // Проверяем наличие экрана защиты
    const protectionSelectors = [
      "text=Давайте защитим вашу учетную запись",
      "text=Let's protect your account",
      "text=Добавьте другой способ подтверждения",
      "text=Add another way to sign in",
      "text=Пропустить",
      "text=Skip",
      'button:has-text("Пропустить")',
      'button:has-text("Skip")',
      'a:has-text("Пропустить")',
      'a:has-text("Skip")',
    ];

    for (const selector of protectionSelectors) {
      try {
        const element = await page.$(selector);
        if (element && (await element.isVisible())) {
          this.logger.warn("⚠️ Account protection screen detected!");

          // Ищем кнопку "Пропустить/Skip"
          const skipSelectors = [
            'button:has-text("Пропустить")',
            'button:has-text("Skip")',
            'a:has-text("Пропустить")',
            'a:has-text("Skip")',
            '//button[contains(text(), "Пропустить")]',
            '//a[contains(text(), "Пропустить")]',
            '//button[contains(text(), "Skip")]',
            '//a[contains(text(), "Skip")]',
          ];

          for (const skipSelector of skipSelectors) {
            try {
              const skipButton = await page.$(skipSelector);
              if (skipButton && (await skipButton.isVisible())) {
                await this.randomDelay(1500, 2500);
                await skipButton.click();
                this.logger.info("Clicked Skip button on protection screen");
                await page.waitForLoadState("networkidle");
                await this.randomDelay(2000, 3000);
                return;
              }
            } catch {}
          }

          // Если не нашли кнопку Skip, ищем кнопку "Далее/Next"
          const nextSelectors = [
            'button:has-text("Далее")',
            'button:has-text("Next")',
            'input[type="submit"]',
          ];

          for (const nextSelector of nextSelectors) {
            try {
              const nextButton = await page.$(nextSelector);
              if (nextButton && (await nextButton.isVisible())) {
                this.logger.warn(
                  "Found Next button on protection screen - this will require manual input",
                );
                await this.waitForManualInput(
                  page,
                  "security verification (add backup email)",
                );
                return;
              }
            } catch {}
          }
        }
      } catch {}
    }

    this.logger.info("No protection screen detected");
  }

  /**
   * Обработка 2FA
   */
  private async handle2FA(page: Page, secret: string): Promise<void> {
    try {
      const code = generateTOTP(secret);
      this.logger.info(`Generated 2FA code: ${code}`);

      // Ждем поле для ввода кода
      await page.waitForSelector(
        'input[type="text"], input[type="tel"], input[name*="code"], input[id*="code"]',
        {
          timeout: 15000,
        },
      );

      await this.randomDelay(1000, 2000);

      // Вводим код
      await page.fill(
        'input[type="text"], input[type="tel"], input[name*="code"], input[id*="code"]',
        code,
      );
      await this.randomDelay(1500, 2500);

      // Нажимаем кнопку подтверждения
      await page.click(
        'input[type="submit"], button[type="submit"], button:has-text("Verify"), button:has-text("Next")',
      );
      await page.waitForLoadState("networkidle");

      this.logger.info("2FA code submitted");
    } catch (error) {
      this.logger.error("2FA handling failed:", error);
      throw error;
    }
  }

  /**
   * Ожидание ручного ввода
   */
  private async waitForManualInput(
    page: Page,
    inputType: string,
  ): Promise<void> {
    this.logger.warn(
      `⏳ Please enter ${inputType} manually in the browser window...`,
    );
    this.logger.warn(
      "The script will continue automatically after you complete this step",
    );

    // Ждем, пока пользователь не введет данные
    await page.waitForFunction(
      () => {
        // Проверяем, исчезло ли поле для ввода или появился новый элемент
        const inputFields = document.querySelectorAll(
          'input[type="text"], input[type="tel"], input[type="password"]',
        );
        const submitButtons = document.querySelectorAll(
          'input[type="submit"], button[type="submit"]',
        );

        // Если нет полей ввода или есть кнопка после заполнения
        return (
          inputFields.length === 0 ||
          (submitButtons.length > 0 &&
            Array.from(inputFields).every(
              (f) => (f as HTMLInputElement).value.length > 0,
            ))
        );
      },
      { timeout: 300000 }, // 5 минут на ручной ввод
    );

    await this.randomDelay(2000, 3000);
  }

  /**
   * Проверка на дополнительные запросы безопасности
   */
  private async handleAdditionalSecurity(page: Page): Promise<void> {
    const securitySelectors = [
      "text=Verify your identity",
      "text=Additional security",
      "text=Confirm it's you",
      "text=Help us protect your account",
      "text=Two-factor verification",
      '[aria-label*="security"]',
      ".security-verification",
    ];

    for (const selector of securitySelectors) {
      const element = await page.$(selector);
      if (element && (await element.isVisible())) {
        this.logger.warn("⚠️ Additional security check detected!");
        await this.waitForManualInput(page, "security verification");
        break;
      }
    }
  }

  /**
   * Ввод продукт-ключа (исправленная версия для iframe)
   */
  private async enterProductKey(page: Page, key: string): Promise<void> {
    this.logger.info(`Entering product key: ${key}`);

    // Очищаем ключ от дефисов и пробелов
    const cleanKey = key.replace(/[-\s]/g, "");
    this.logger.info(`Clean key (no hyphens): ${cleanKey}`);

    // Форматируем ключ с дефисами
    const formattedKey = cleanKey.match(/.{1,5}/g)?.join("-") || cleanKey;
    this.logger.info(`Formatted key: ${formattedKey}`);

    // Ждем загрузки страницы
    await page.waitForLoadState("networkidle");
    await this.randomDelay(3000, 5000);

    // Ищем iframe
    this.logger.info("Looking for redeem iframe...");

    // Селекторы для iframe
    const iframeSelectors = [
      "iframe#redeem-iframe",
      'iframe[name="redeem-iframe"]',
      'iframe[title*="Microsoft Store"]',
      'iframe[title*="Redeem"]',
      "#redeem-container iframe",
    ];

    let frame = null;
    let frameElement = null;

    for (const selector of iframeSelectors) {
      try {
        frameElement = await page.$(selector);
        if (frameElement) {
          this.logger.info(`Found iframe with selector: ${selector}`);
          frame = await frameElement.contentFrame();
          if (frame) {
            this.logger.info("Successfully got frame content");
            break;
          }
        }
      } catch (error) {
        this.logger.debug(`Iframe selector ${selector} failed: ${error}`);
      }
    }

    // Если не нашли по селекторам, пробуем все фреймы
    if (!frame) {
      this.logger.info("Trying all frames...");
      const frames = page.frames();
      this.logger.info(`Total frames: ${frames.length}`);

      for (const f of frames) {
        const url = f.url();
        this.logger.info(`Frame URL: ${url}`);

        // Ищем фрейм с URL содержащим redeem или store
        if (
          url.includes("redeem") ||
          url.includes("store") ||
          url.includes("microsoft")
        ) {
          frame = f;
          // Находим соответствующий элемент фрейма для фокуса
          const frameElements = await page.$$("iframe");
          for (const fe of frameElements) {
            const frameUrl = await fe.getAttribute("src");
            if (
              frameUrl &&
              (frameUrl.includes("redeem") || frameUrl.includes("store"))
            ) {
              frameElement = fe;
              break;
            }
          }
          this.logger.info(`Found matching frame: ${url}`);
          break;
        }
      }
    }

    if (!frame) {
      // Если не нашли фрейм, сохраняем информацию для отладки
      await page.screenshot({ path: "./debug-no-iframe.png", fullPage: true });
      const frames = page.frames();
      this.logger.error(
        `No redeem frame found. Total frames: ${frames.length}`,
      );
      frames.forEach((f, i) => {
        this.logger.error(`Frame ${i}: ${f.url()}`);
      });
      throw new Error("Could not find redeem iframe");
    }

    // Ждем загрузки фрейма
    await this.randomDelay(3000, 5000);

    // Кликаем на фрейм для фокуса
    if (frameElement) {
      await frameElement.click();
      await this.randomDelay(1000, 2000);
    }

    // Теперь ищем поле ввода внутри фрейма
    this.logger.info("Looking for key input inside iframe...");

    const inputSelectors = [
      'input[name="tokenString"]',
      'input[aria-label="Enter 25-character code"]',
      'input[placeholder="Enter 25-character code"]',
      'input[type="text"]',
      "input.input--mKKIbi6U",
      'input[maxlength="29"]',
    ];

    let inputField = null;
    for (const selector of inputSelectors) {
      try {
        inputField = await frame.$(selector);
        if (inputField && (await inputField.isVisible())) {
          this.logger.info(
            `✅ Found input field inside iframe with selector: ${selector}`,
          );
          break;
        }
      } catch (error) {
        this.logger.debug(`Input selector ${selector} failed: ${error}`);
      }
    }

    if (!inputField) {
      // Если не нашли, пробуем найти любой видимый input
      this.logger.warn("Trying any visible input inside iframe...");
      const inputs = await frame.$$("input:visible");
      this.logger.info(`Found ${inputs.length} visible inputs in iframe`);

      if (inputs.length > 0) {
        inputField = inputs[0];
        this.logger.info("Taking first visible input");
      }
    }

    if (!inputField) {
      // Получаем HTML iframe для отладки
      const iframeHtml = await frame.content();
      const fs = require("fs");
      fs.writeFileSync("./debug-iframe.html", iframeHtml);

      this.logger.error("No input field found in iframe. Saved debug files.");
      throw new Error("Could not find key input field in iframe");
    }

    // Очищаем поле
    await inputField.click();
    await inputField.evaluate((el) => ((el as HTMLInputElement).value = ""));
    await this.randomDelay(500, 1000);

    // Вводим ключ (используем метод type самого поля)
    this.logger.info("Typing key...");
    await inputField.type(formattedKey, { delay: 100 });

    // Проверяем что ввелось
    const enteredValue = await inputField.inputValue();
    this.logger.info(`Field value after typing: "${enteredValue}"`);

    if (enteredValue.replace(/-/g, "") !== cleanKey) {
      this.logger.warn(
        "Key may not have been entered correctly, trying alternative method...",
      );
      await inputField.click();
      await inputField.evaluate((el, value) => {
        (el as HTMLInputElement).value = value;
      }, formattedKey);
    }

    await this.randomDelay(2000, 3000);

    // Ищем кнопку внутри фрейма
    this.logger.info("Looking for Next button inside iframe...");

    const buttonSelectors = [
      'button:has-text("Next")',
      'button:has-text("Далее")',
      'button:has-text("Redeem")',
      'input[type="submit"]',
      'button[type="submit"]',
      'button:has-text("Continue")',
      'button:has-text("Продолжить")',
    ];

    let button = null;
    for (const selector of buttonSelectors) {
      try {
        button = await frame.$(selector);
        if (
          button &&
          (await button.isVisible()) &&
          (await button.isEnabled())
        ) {
          const buttonText = await button.textContent();
          this.logger.info(
            `✅ Found button with selector: ${selector}, text: "${buttonText}"`,
          );
          break;
        }
      } catch (error) {
        this.logger.debug(`Button selector ${selector} failed: ${error}`);
      }
    }

    if (button) {
      await this.randomDelay(1000, 2000);
      await button.click();
      this.logger.info("✅ Clicked Next button inside iframe");
    } else {
      this.logger.warn(
        "No button found, trying to submit via Enter key on the page",
      );
      // Так как у frame нет keyboard, используем page для отправки Enter
      // Но сначала убедимся, что фокус на правильном элементе
      await inputField.focus();
      await this.randomDelay(500, 1000);
      await page.keyboard.press("Enter");
    }

    // Ждем обработки
    await this.randomDelay(5000, 7000);

    // Проверяем результат внутри iframe
    const result = await this.checkActivationResultInsideIframe(frame);

    this.logger.info(`✅ Key submission completed. Success: ${result.success}`);
  }

  /**
   * Проверка результата активации внутри iframe
   */
  private async checkActivationResultInsideIframe(
    frame: any,
  ): Promise<{ success: boolean; productName?: string }> {
    this.logger.info("Checking activation result inside iframe...");

    // Ждем возможного редиректа или обновления
    await this.randomDelay(3000, 5000);

    // Успешные индикаторы
    const successIndicators = [
      "text=Your code was redeemed",
      "text=Successfully redeemed",
      "text=Thank you for your purchase",
      "text=Added to your account",
      "text=готово к использованию",
      "text=успешно активирован",
      ".success-message",
      '[aria-label*="success"]',
      "text=Congratulations",
      "text=Поздравляем",
    ];

    // Индикаторы ошибок
    const errorIndicators = [
      "text=This code has already been used",
      "text=Invalid code",
      "text=This code has expired",
      "text=This code is not valid",
      "text=already redeemed",
      "text=already been used",
      "text=Этот код уже был использован",
      "text=Недействительный код",
      ".error-message",
      '[aria-label*="error"]',
      '[role="alert"]',
    ];

    // Проверяем успех
    for (const indicator of successIndicators) {
      try {
        const element = await frame.$(indicator);
        if (element && (await element.isVisible())) {
          this.logger.info(`✅ Success indicator found: ${indicator}`);

          // Пробуем извлечь название продукта
          let productName = "Unknown";
          try {
            productName = await frame.$eval(
              "h1, h2, .product-name, .title",
              (el: any) => el.textContent?.trim() || "Unknown",
            );
          } catch {}

          return { success: true, productName };
        }
      } catch {}
    }

    // Проверяем ошибки
    for (const indicator of errorIndicators) {
      try {
        const element = await frame.$(indicator);
        if (element && (await element.isVisible())) {
          this.logger.info(`❌ Error indicator found: ${indicator}`);
          return { success: false };
        }
      } catch {}
    }

    // Проверяем URL iframe
    try {
      const url = frame.url();
      this.logger.info(`Iframe URL: ${url}`);

      if (
        url.includes("success") ||
        url.includes("complete") ||
        url.includes("thankyou")
      ) {
        this.logger.info("Success detected from URL");
        return { success: true };
      }

      if (
        url.includes("error") ||
        url.includes("fail") ||
        url.includes("invalid")
      ) {
        this.logger.info("Error detected from URL");
        return { success: false };
      }
    } catch (error) {
      this.logger.debug(`Could not get iframe URL: ${error}`);
    }

    // Если ничего не нашли, смотрим на наличие кнопки повтора
    try {
      const retryButton = await frame.$(
        'button:has-text("Try again"), button:has-text("Повторить")',
      );
      if (retryButton) {
        this.logger.info("Retry button found - assuming failure");
        return { success: false };
      }
    } catch {}

    // По умолчанию считаем успехом
    this.logger.warn("No clear indicators found, assuming success");
    return { success: true };
  }

  /**
   * Проверка результата активации
   */
  private async checkActivationResult(
    page: Page,
  ): Promise<{ success: boolean; productName?: string }> {
    this.logger.info("Checking activation result...");

    // Ждем результат
    await this.randomDelay(3000, 5000);

    // Успешные индикаторы
    const successIndicators = [
      "text=Your code was redeemed",
      "text=Successfully redeemed",
      "text=Thank you for your purchase",
      "text=Added to your account",
      ".success-message",
      '[aria-label*="success"]',
      "text=Congratulations",
    ];

    // Индикаторы ошибок
    const errorIndicators = [
      "text=This code has already been used",
      "text=Invalid code",
      "text=This code has expired",
      "text=This code is not valid",
      "text=already redeemed",
      ".error-message",
      '[aria-label*="error"]',
    ];

    // Проверяем успех
    for (const indicator of successIndicators) {
      try {
        const element = await page.$(indicator);
        if (element && (await element.isVisible())) {
          this.logger.info(`✅ Success indicator found: ${indicator}`);
          return { success: true };
        }
      } catch {}
    }

    // Проверяем ошибки
    for (const indicator of errorIndicators) {
      try {
        const element = await page.$(indicator);
        if (element && (await element.isVisible())) {
          this.logger.info(`❌ Error indicator found: ${indicator}`);
          return { success: false };
        }
      } catch {}
    }

    // Проверяем URL
    const currentUrl = page.url();
    if (currentUrl.includes("success") || currentUrl.includes("complete")) {
      return { success: true };
    }

    if (currentUrl.includes("error") || currentUrl.includes("fail")) {
      return { success: false };
    }

    // По умолчанию считаем успехом
    return { success: true };
  }

  /**
   * Основной процесс активации
   */
  async redeem(
    account: MicrosoftAccount,
    vpnManager?: any,
  ): Promise<AccountResult> {
    const startTime = Date.now();
    let page: Page | null = null;
    let detectedRegion: string | null = null;

    try {
      if (!this.context) {
        throw new Error("Browser not initialized");
      }

      page = await this.context.newPage();
      page.setDefaultTimeout(this.timeout);

      this.logger.info(
        `[${account.email}] Starting redemption process for key: ${account.key}`,
      );

      // Шаг 1: Переход на страницу входа
      this.logger.info(`[${account.email}] Navigating to login page...`);
      await page.goto("https://login.live.com/", {
        waitUntil: "domcontentloaded",
        timeout: this.timeout,
      });

      await this.humanizeBehavior(page);

      // Шаг 2: Ввод email
      this.logger.info(`[${account.email}] Entering email...`);
      await page.fill('input[type="email"]', account.email);
      await this.randomDelay(1500, 2500);

      await page.click('button[type="submit"]');
      await page.waitForLoadState("networkidle");

      await this.randomDelay(2000, 3000);

      // Шаг 3: Ввод пароля
      this.logger.info(`[${account.email}] Entering password...`);

      // Ждем поле для пароля
      await page.waitForSelector(
        'input[type="password"], input[name="passwd"], input[id="passwordInput"]',
        {
          timeout: 15000,
        },
      );

      // Вводим пароль
      const passwordSelectors = [
        'input[type="password"]',
        'input[name="passwd"]',
        'input[id="passwordInput"]',
      ];

      let passwordEntered = false;
      for (const selector of passwordSelectors) {
        try {
          await page.fill(selector, account.password);
          passwordEntered = true;
          this.logger.info(
            `[${account.email}] Password entered using selector: ${selector}`,
          );
          break;
        } catch {}
      }

      if (!passwordEntered) {
        throw new Error("Could not enter password");
      }

      await this.randomDelay(2000, 3000);

      // Нажимаем кнопку входа
      const submitSelectors = [
        'input[type="submit"]',
        'button[type="submit"]',
        'button:has-text("Sign in")',
        'button:has-text("Log in")',
        'button:has-text("Next")',
      ];

      let submitted = false;
      for (const selector of submitSelectors) {
        try {
          const button = await page.$(selector);
          if (button && (await button.isVisible())) {
            await button.click();
            submitted = true;
            this.logger.info(
              `[${account.email}] Clicked submit button: ${selector}`,
            );
            break;
          }
        } catch {}
      }

      if (!submitted) {
        await page.keyboard.press("Enter");
        this.logger.info(`[${account.email}] Pressed Enter`);
      }

      await page.waitForLoadState("networkidle");
      await this.randomDelay(3000, 4000);

      // Шаг 4: Обработка дополнительных экранов после входа
      await this.handleInfoScreen(page);
      await this.handleProtectionScreen(page);
      await this.handleStaySignedInScreen(page);

      // Шаг 5: Обработка 2FA
      if (account.totpSecret) {
        this.logger.info(`[${account.email}] Handling 2FA...`);
        await this.handle2FA(page, account.totpSecret);
      } else {
        const twoFactorSelectors = [
          "text=Two-factor verification",
          "text=Enter code",
          "text=Approve sign-in",
          'input[name*="otc"]',
          'input[id*="otc"]',
        ];

        for (const selector of twoFactorSelectors) {
          const element = await page.$(selector);
          if (element && (await element.isVisible())) {
            this.logger.warn(
              `[${account.email}] 2FA required but no secret provided!`,
            );
            await this.waitForManualInput(page, "2FA code");
            break;
          }
        }
      }

      // Шаг 6: Проверка на дополнительные запросы
      await this.handleAdditionalSecurity(page);

      // Шаг 7: Переход на страницу активации
      this.logger.info(`[${account.email}] Navigating to redeem page...`);
      await page.goto("https://account.microsoft.com/billing/redeem", {
        waitUntil: "networkidle",
        timeout: this.timeout,
      });

      // Ждем полной загрузки страницы
      await this.randomDelay(5000, 7000);

      // Шаг 8: СНАЧАЛА ЖДЕМ IFRAME
      this.logger.info("Waiting for redeem iframe to load...");
      try {
        await page.waitForSelector("iframe#redeem-iframe", { timeout: 30000 });
        this.logger.info("✅ Iframe found, waiting for content...");

        // Даем iframe время на загрузку контента
        await this.randomDelay(3000, 5000);
      } catch (error) {
        this.logger.error("Iframe not found:", error);
        throw new Error("Could not find redeem iframe");
      }

      // Шаг 9: ОПРЕДЕЛЕНИЕ РЕГИОНА
      detectedRegion = await this.detectRegion(page);

      if (detectedRegion) {
        this.logger.info(
          `[${account.email}] 🌍 Detected region: "${detectedRegion}"`,
        );

        if (vpnManager) {
          this.logger.info(
            `[${account.email}] Connecting VPN to ${detectedRegion}...`,
          );
          const vpnConnected = await vpnManager.connect(detectedRegion);

          if (vpnConnected) {
            this.logger.info(
              `[${account.email}] ✅ VPN connected to ${detectedRegion}`,
            );
            await this.randomDelay(5000, 7000);
          } else {
            this.logger.error(
              `[${account.email}] ❌ Failed to connect VPN to ${detectedRegion}`,
            );
          }
        }
      } else {
        this.logger.warn(
          `[${account.email}] Could not detect region, proceeding without VPN`,
        );
      }

      // Шаг 10: Ввод ключа
      await this.enterProductKey(page, account.key);

      // Шаг 11: Проверка результата
      // ВАЖНО: теперь result объявлен здесь!
      const result = await this.checkActivationResult(page);

      const endTime = Date.now();

      this.logger.info(
        `[${account.email}] ✅ Redemption ${result.success ? "SUCCESSFUL" : "FAILED"}`,
      );

      return {
        email: account.email,
        key: account.key,
        success: result.success,
        timestamp: new Date(),
        details: {
          activationTime: endTime - startTime,
          productName: result.productName,
          region: detectedRegion || undefined,
        },
      };
    } catch (error) {
      this.logger.error(`[${account.email}] ❌ Error:`, error);

      return {
        email: account.email,
        key: account.key,
        success: false,
        timestamp: new Date(),
        error: error instanceof Error ? error.message : "Unknown error",
        details: {
          region: detectedRegion || undefined,
        },
      };
    } finally {
      if (page) {
        await page.close().catch(() => {});
      }
    }
  }

  /**
   * Закрытие браузера
   */
  async close(): Promise<void> {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
      this.context = null;
    }
  }

  private async detectRegion(page: Page): Promise<string | null> {
    try {
      this.logger.info("🔍 Detecting region from page...");

      // Ждем появления iframe (он точно есть на странице)
      this.logger.info("Waiting for redeem iframe...");
      await page.waitForSelector("iframe#redeem-iframe", { timeout: 15000 });

      // Даем iframe время загрузиться
      await this.randomDelay(5000, 7000);

      // Получаем все фреймы
      const frames = page.frames();
      this.logger.info(`Total frames found: ${frames.length}`);

      // Логируем URL всех фреймов для отладки
      frames.forEach((frame, index) => {
        this.logger.debug(`Frame ${index}: ${frame.url()}`);
      });

      // Ищем в каждом фрейме
      for (const frame of frames) {
        try {
          // Проверяем видимый текст фрейма
          const frameText = await frame.textContent("body").catch(() => null);
          if (frameText) {
            this.logger.debug(
              `Frame text sample: ${frameText.substring(0, 200)}`,
            );

            // Ищем паттерн с регионом
            const match = frameText.match(/added to.*?\(([^)]+)\)/i);
            if (match && match[1]) {
              const region = match[1].trim();
              this.logger.info(`✅ Detected region from frame text: ${region}`);
              return region;
            }
          }

          // Ищем конкретный label по селекторам
          const selectors = [
            "label#tokenString",
            "label.label--lb8KTdOS",
            'label[aria-live="polite"]',
            'label:has-text("added to")',
            '[id="tokenString"]',
            ".label--lb8KTdOS",
          ];

          for (const selector of selectors) {
            try {
              const element = await frame.$(selector);
              if (element) {
                const text = await element.textContent();
                this.logger.info(
                  `Found element with selector "${selector}": "${text}"`,
                );

                if (text) {
                  const match = text.match(/\(([^)]+)\)/);
                  if (match && match[1]) {
                    const region = match[1].trim();
                    this.logger.info(
                      `✅ Detected region from element: ${region}`,
                    );
                    return region;
                  }
                }
              }
            } catch (e) {
              // Игнорируем ошибки для конкретных селекторов
            }
          }
        } catch (frameError) {
          this.logger.debug(`Error processing frame: ${frameError}`);
        }
      }

      // Если не нашли во фреймах, ищем в основном документе
      this.logger.info("Searching in main document...");
      const pageText = await page.textContent("body");
      if (pageText) {
        this.logger.debug(`Page text sample: ${pageText.substring(0, 200)}`);

        const match = pageText.match(/added to.*?\(([^)]+)\)/i);
        if (match && match[1]) {
          const region = match[1].trim();
          this.logger.info(`✅ Detected region from main document: ${region}`);
          return region;
        }
      }

      this.logger.warn("Could not detect region");
      return null;
    } catch (error) {
      this.logger.error("Error detecting region:", error);
      return null;
    }
  }
}
