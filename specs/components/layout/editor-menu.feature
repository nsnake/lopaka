Feature: Editor menu
  Page transfer, code export, and help actions are grouped under the Editor
  menu in the top bar.

  Scenario: Open the editor dropdown menu
    Given the editor is open
    When the user clicks "Editor" in the top bar
    Then a dropdown menu opens under "Editor"
    And the menu offers "Export project", "Import project", "Export code", and "Help"
    When the user clicks outside the menu
    Then the dropdown menu closes

  Scenario: Export the current page to a file
    Given the editor is open with a design on the canvas
    When the user chooses "Export project" then "To file" from the Editor menu
    Then a page data file is downloaded
    And the file contains the platform, display size, background, title, and layers of the current page

  Scenario: Export the current page to the clipboard
    Given the editor is open with a design on the canvas
    When the user chooses "Export project" then "To clipboard" from the Editor menu
    Then the current page data is copied to the clipboard in the same format as the exported file

  Scenario: Import a page from an exported file
    Given the user chooses "Import project" then "From file" from the Editor menu
    When the user selects a page data file exported from Lopaka
    Then the editor restores the page platform, display size, background, title, and layers

  Scenario: Import code from a file through the menu
    Given the user chooses "Import project" then "From file" from the Editor menu
    When the user selects a generated source code file
    Then the source code is imported the same way as the import action in the code panel

  Scenario: Import a page from the clipboard
    Given the clipboard contains exported Lopaka page data
    When the user chooses "Import project" then "From clipboard" from the Editor menu
    Then the editor restores the page from the clipboard data

  Scenario: Open the code panel from the Editor menu
    Given the Editor menu is open
    When the user chooses "Export code"
    Then the "Export code" panel opens

  Scenario: Open help from the Editor menu
    Given the Editor menu is open
    When the user chooses "Help"
    Then the help panel with shortcuts is shown
    When the user closes the help panel
    Then the help panel is hidden
