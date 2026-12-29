Feature: Language switcher
  The language switcher in the editor toolbar offers every supported
  language by its native name and highlights the active one.

  Scenario: Switch the interface to Chinese from the toolbar
    Given the editor is shown in English
    When the user selects "简体中文" in the language switcher
    Then the working menus and operation explanations are shown in Chinese
    And the switcher shows Chinese as the active language

  Scenario: Switch the interface back to English from the toolbar
    Given the editor is shown in Chinese
    When the user selects "English" in the language switcher
    Then the working menus and operation explanations are shown in English
    And the switcher shows English as the active language
