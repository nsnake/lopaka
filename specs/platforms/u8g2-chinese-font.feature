Feature: U8g2 Chinese font from .c font source
  As a user creating U8g2 projects with Chinese text
  I want to load an existing U8g2 .c font (for example a GB2312 font with Chinese glyphs)
  So that the editor preview shows the Chinese text and the generated code references the exact font symbol

  Scenario: Loading a .c font makes its glyphs available to text layers
    Given a U8g2 project is open
    When the user loads a local .c font file containing Chinese glyphs
    Then the font appears in the font list
    And a text layer using that font measures and draws Chinese characters with the font glyphs

  Scenario: Generated code references the exact font symbol from the .c source
    Given a text layer uses a loaded .c font whose symbol is u8g2_font_wqy12_t_gb2312
    When the user generates source code
    Then the code sets the font with u8g2_font_wqy12_t_gb2312
    And non-ASCII text is drawn with drawUTF8

  Scenario: Existing BDF fonts keep generating the transparent variant symbol
    Given a text layer uses a built-in BDF font named 6x10
    When the user generates source code
    Then the code sets the font with u8g2_font_6x10_tr

  Scenario: Missing glyphs are reported next to the text
    Given a text layer uses a loaded .c font
    And the text contains a character the font does not provide
    When the user edits the text
    Then the inspector lists the missing characters with their Unicode code points

  Scenario: Generated code with a Chinese font can be imported back
    Given generated code that sets u8g2_font_wqy12_t_gb2312 and draws Chinese text with drawUTF8
    When the user imports the code
    Then the imported text layer keeps the Chinese text and the same font

  Scenario: Chinese fonts are offered through the configured font service
    Given a font service address is configured for the U8g2 project
    When the user opens the font menu
    Then Chinese GB fonts such as wqy12_t_gb2312 are listed
    And selecting one loads it through the font service instead of the CDN directly

  Scenario: Font service fetches and retains a font on first request
    Given a font file that the font service has not retained yet
    When the font is requested through the font service
    Then the service retrieves it from the upstream CDN, retains it, and serves it

  Scenario: Administrator removes a retained font from the service
    Given a font file retained by the font service
    When the administrator deletes it with the service token
    Then it no longer appears in the retained font list
    And the next request retrieves it from the upstream CDN again
