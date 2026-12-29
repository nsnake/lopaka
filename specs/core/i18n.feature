Feature: Interface language
  The editor interface languages can be switched between the supported
  locales, and the choice is remembered for the next visit. Adding another
  language only requires registering its locale pack with the framework.

  Scenario: First visit follows the browser language
    Given no saved interface language preference
    And the browser language is Chinese
    When the user opens the editor
    Then the working menus and operation explanations are shown in Chinese

  Scenario: First visit with an unsupported browser language
    Given no saved interface language preference
    And the browser language is French
    When the user opens the editor
    Then the working menus and operation explanations are shown in English

  Scenario: Saved language preference wins over the browser language
    Given the saved interface language is Chinese
    And the browser language is English
    When the user opens the editor
    Then the working menus and operation explanations are shown in Chinese

  Scenario: Switching the interface language
    Given the editor is shown in English
    When the user switches the interface language to Chinese
    Then the working menus and operation explanations switch to Chinese immediately
    And the choice is saved for the next visit

  Scenario: A newly registered language becomes selectable
    Given a locale pack is registered for a new supported language
    When the user opens the language switcher
    Then the new language is offered alongside the existing languages
