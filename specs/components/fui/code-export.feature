Feature: Export code
  Generated code stays hidden while designing and appears on demand
  through the export code action in the Editor menu.

  Scenario: Code panel is hidden by default
    Given the editor is open
    Then the code output panel is not shown
    And the canvas uses the available height

  Scenario: Open and close the code panel
    Given the editor is open
    When the user chooses "Export code" from the Editor menu
    Then the code panel opens at the bottom of the workspace
    And the generated source code for the selected platform is shown
    When the user clicks close on the code panel
    Then the code panel is hidden again

  Scenario: Copy code from the code panel
    Given the code panel is open
    When the user clicks copy
    Then the generated code is copied to the clipboard

  Scenario: Adjust the code panel height
    Given the code panel is open
    When the user drags the top edge of the code panel
    Then the code panel height follows the drag
    And the height is remembered the next time the panel opens

  Scenario: Open code settings from the code panel
    Given the code panel is open
    When the user clicks the settings button
    Then the code generation settings are shown in a popover
    And changing a setting updates the generated code

  Scenario: Import code from the code panel
    Given the code panel is open on a platform that can parse source code
    Then the import code action is available in the code panel header
    And selecting an exported page data file restores that page

  Scenario: Export code to a file from the code panel
    Given the code panel is open
    When the user clicks "Export to file"
    Then the generated source code is downloaded as a file
