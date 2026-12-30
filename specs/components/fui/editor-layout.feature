Feature: Editor workspace layout
  The editor keeps drawing tools, layer management and layer properties
  arranged around the canvas so that designing stays the visual focus.

  Scenario: Drawing tools live on the left edge
    Given the editor is open
    Then the drawing tools are shown in a vertical strip on the left side of the workspace
    And each tool shows its name in a tooltip when hovered

  Scenario: Selecting a drawing tool from the left strip
    Given the editor is open
    When the user clicks a drawing tool in the left strip
    Then that tool becomes active and is highlighted in the strip

  Scenario: Zooming from the left tool strip
    Given the editor is open
    When the user clicks zoom in in the left tool strip
    Then the canvas zoom level increases
    When the user clicks zoom out in the left tool strip
    Then the canvas zoom level decreases
    And the zoom controls show their shortcut keys in tooltips when hovered

  Scenario: Managing layers from the left panel
    Given the editor has selected layers
    When the user activates the group action in the layers panel
    Then the selected layers are grouped together
    When the user activates the ungroup action
    Then the selected layers leave their group
    When the user activates the merge action
    Then the selected layers are merged into a bitmap layer
    When the user activates the delete action
    Then the selected layers are removed

  Scenario: Layer actions show shortcut hints in tooltips
    Given the editor is open
    When the user hovers a layer action in the layers panel
    Then its tooltip shows the action name together with its shortcut keys

  Scenario: Shortcut help stays out of the way
    Given the editor is open with no layer selected
    Then the layer properties panel shows no shortcut list by default
    When the user clicks the keyboard symbol button in the top bar
    Then a compact shortcut panel is shown
    When the user clicks outside the shortcut panel
    Then the shortcut panel is hidden
