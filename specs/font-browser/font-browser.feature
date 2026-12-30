Feature: U8g2 font browser and preview pages
  As a user choosing a U8g2 font for embedded firmware
  I want to browse the full upstream font catalog, filter it, and preview any font with arbitrary text
  So that I can verify glyph coverage (including Chinese), pixel height, and readability before using the font

  Scenario: Top navigation switches between the editor and the font catalog
    Given the application is open on any page
    When the user activates the editor entry in the top navigation
    Then the graphics editor for the current platform is shown
    When the user activates the fonts entry in the top navigation
    Then the font catalog page is shown without reloading the application

  Scenario: Font catalog lists the full upstream U8g2 font set
    Given the generated static font catalog is available on the server
    When the user opens the font catalog page
    Then every font named u8g2_font_* in the catalog appears with its family, mode, charset and pixel height when known
    And the header shows how many fonts are shown out of the total

  Scenario: Catalog is served from the generated static catalog and can be manually refreshed
    Given the font catalog page is opened
    When the catalog is shown
    Then the catalog data comes from the server-generated static files with the time they were generated
    And no font catalog data is stored in the browser's local storage
    When the user activates manual refresh
    Then the catalog and indexes are re-fetched from the server bypassing caches

  Scenario: Filtering by name, height, mode and charset
    Given the catalog shows the full font list
    When the user types a fragment into the name search
    Then only fonts whose name contains the fragment are shown
    When the user narrows the height range
    Then fonts outside the range are hidden and fonts with unknown height are only shown for the full range
    When the user cycles a mode or charset filter button
    Then the filter cycles between any, only-include and exclude, and matching fonts are shown or hidden accordingly

  Scenario: Chinese fonts form their own charset class
    Given the catalog is loaded
    When the user restricts the charset filter to the Chinese class
    Then Chinese and GB2312 fonts such as wqy12_t_gb2312 are shown
    And ordinary symbol fonts are not shown

  Scenario: Filtering by required characters
    Given the glyph coverage index is loaded
    When the user enters characters such as 你好 into the character search
    Then only fonts containing every entered character are shown
    And fonts whose coverage is not yet indexed do not satisfy the character search

  Scenario: Previewing a font with arbitrary text
    Given a font is selected in the catalog
    When the user opens its preview page
    Then the current preview text is rendered with that exact font variant on a configurable canvas
    When the user changes the text, the canvas width or height, or the integer zoom
    Then the preview re-renders with the new settings
    And the settings are kept in the page address so the preview can be shared

  Scenario: Missing glyphs are reported exactly
    Given a font preview text containing characters the font does not provide
    When the preview renders
    Then the status line reports how many characters were rendered out of the total
    And lists each missing character once with its Unicode code point

  Scenario: Browsing and inserting glyphs
    Given a font preview page has loaded a font
    When the glyph browser is shown
    Then the font glyphs are grouped by Unicode block with bilingual block names
    When the user activates a glyph
    Then that character is appended to the preview text and the preview re-renders

  Scenario: Copying the font symbol and opening reference links
    Given a font preview page
    When the user activates copy font name
    Then the exact symbol such as u8g2_font_wqy12_t_gb2312 is on the clipboard for use in u8g2_SetFont
    And links to the font wiki page and its .c source are available

  Scenario: Loading a local font file
    Given the font preview page
    When the user selects a local .c or .bdf font file
    Then the font is decoded locally, previewed and browsable like a catalog font
    And no file content is uploaded anywhere

  Scenario: Sending a catalog font to the editor
    Given a font preview page for a catalog font
    When the user activates use in editor
    Then the editor opens on the U8g2 platform with the font registered in its font list
    And a text layer using the font and the preview text is placed on the screen
    And generated code references the exact font symbol

  Scenario: Interface language applies to the font pages
    Given the interface language is English or Simplified Chinese
    When the user opens the font catalog or preview page
    Then all filter labels, controls and status messages are shown in the selected language
    And font names, symbols and preview text remain unchanged

  Scenario: Deep links and legacy preview address keep working
    Given a link to a font preview page with its settings in the address
    When the link is opened or the page is refreshed
    Then the same font, text, canvas size and zoom are shown
    When the legacy standalone font preview address is opened
    Then the user is taken to the font catalog
