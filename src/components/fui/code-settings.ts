export type CodeSettings = Record<string, boolean>;

type CodeSettingsPlatform = {
    getTemplate(): string;
    getTemplates(): Record<string, unknown>;
    setTemplate(name: string): void;
    getTemplateSettings(): CodeSettings;
};

export function applySavedCodeSettings(settings: CodeSettings, savedSettings: unknown): void {
    if (!savedSettings || typeof savedSettings !== 'object') return;

    for (const key of Object.keys(settings)) {
        const savedValue = (savedSettings as Record<string, unknown>)[key];
        if (typeof savedValue === 'boolean') settings[key] = savedValue;
    }
}

/**
 * Apply the saved template and code settings for a platform. Kept outside the
 * settings component so code generation works before the export panel opens.
 */
export function initPlatformCodeSettings(
    platformId: string,
    platform: CodeSettingsPlatform,
    storage: Storage = localStorage
): void {
    const templates = platform.getTemplates();
    const savedTemplate = storage.getItem(`lopaka_${platformId}_code_template`);
    if (savedTemplate && templates && savedTemplate in templates) {
        platform.setTemplate(savedTemplate);
    }
    const savedSettings = storage.getItem(`lopaka_${platformId}_code_settings`);
    if (!savedSettings) return;
    try {
        applySavedCodeSettings(platform.getTemplateSettings(), JSON.parse(savedSettings));
    } catch {
        // Ignore malformed saved settings and keep the platform defaults.
    }
}
