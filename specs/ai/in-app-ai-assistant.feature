Feature: In-app AI assistant
  As a Lopaka editor user
  I want to describe a screen design in plain language and let a model I configure build it with Lopaka tools
  So that I can create embedded screens without placing every layer by hand

  Background:
    Given the Lopaka editor is open

  Scenario: Open the assistant panel and save model settings
    When the user opens the AI panel and enters a base URL, model name, and API key
    Then the settings are stored only in the current browser
    And the API key is shown masked in the panel

  Scenario: Describe a screen and build it step by step
    Given the user has configured a tool-capable model
    When the user asks for a title, a large temperature readout, and a battery icon on a 128x64 screen
    Then the assistant first reads the screen summary, layer list, and capabilities
    And it creates each layer through the editor tools
    And the panel shows every tool call the assistant made
    And the canvas shows the finished design

  Scenario: The assistant corrects itself from a tool error
    Given the assistant creates a layer with an unsupported property
    When the editor rejects the call with a structured error
    Then the error is returned to the assistant
    And the assistant retries with valid properties
    And no invalid layer is left on the screen

  Scenario Outline: Stop or limit the assistant run
    Given the assistant is making progress on a request
    When <event>
    Then the run ends without an uncaught error
    And already completed changes remain on the screen as one undo step

    Examples:
      | event                                  |
      | the user presses Stop                  |
      | the maximum tool steps are reached     |

  Scenario: Undo a whole assistant turn at once
    Given an assistant request changed several layers
    When the user undoes once
    Then every change from that request is reverted together
    And redo restores the same set of changes together

  Scenario: Read-only screens cannot be changed by the assistant
    Given the editor is in read-only mode
    When the user opens the AI panel
    Then sending a request is disabled
    And the assistant makes no change to the screen

  Scenario: Missing model configuration fails without changes
    Given the user has not configured a model or API key
    When the user sends a design request
    Then the panel reports that configuration is missing
    And no network request is made
    And the screen is unchanged

  Scenario: Model service errors are reported without changes
    Given the configured model service is unavailable
    When the user sends a design request
    Then the panel reports the service error
    And the screen is unchanged

  Scenario: Context changes do not leak into a running request
    Given the assistant prepared a change for the current platform and display
    When the user switches platform or display size
    Then the next tool call is validated against the new context
    And a stale call is rejected instead of landing on the wrong screen
