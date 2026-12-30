import { describe, expect, it } from 'vitest';
import { applySavedCodeSettings, initPlatformCodeSettings } from './code-settings';

function createPlatform() {
    const settings = { wrap: true, include_fonts: true };
    const platform = {
        currentTemplate: 'default',
        getTemplate: () => platform.currentTemplate,
        getTemplates: () => ({ default: { settings }, compact: { settings: { wrap: true } } }),
        setTemplate: (name: string) => {
            platform.currentTemplate = name;
        },
        getTemplateSettings: () => settings,
    };
    return { platform, settings };
}

function createStorage(values: Record<string, string>): Storage {
    return {
        getItem: (key: string) => values[key] ?? null,
    } as Storage;
}

describe('code settings', () => {
    it('keeps platform defaults when there are no saved choices', () => {
        const settings = { wrap: true, include_fonts: true };

        applySavedCodeSettings(settings, {});

        expect(settings).toEqual({ wrap: true, include_fonts: true });
    });

    it('applies explicit saved choices only for settings supported by the platform', () => {
        const settings = { wrap: true, include_fonts: true };

        applySavedCodeSettings(settings, { wrap: false, unsupported: false });

        expect(settings).toEqual({ wrap: false, include_fonts: true });
    });

    it('restores the saved template and settings for a platform', () => {
        const { platform, settings } = createPlatform();
        const storage = createStorage({
            lopaka_test_code_template: 'compact',
            lopaka_test_code_settings: JSON.stringify({ wrap: false }),
        });

        initPlatformCodeSettings('test', platform, storage);

        expect(platform.getTemplate()).toBe('compact');
        expect(settings).toEqual({ wrap: false, include_fonts: true });
    });

    it('keeps the default template when the saved template is unknown', () => {
        const { platform } = createPlatform();
        const storage = createStorage({ lopaka_test_code_template: 'removed' });

        initPlatformCodeSettings('test', platform, storage);

        expect(platform.getTemplate()).toBe('default');
    });
});
