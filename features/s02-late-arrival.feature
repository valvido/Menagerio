# Draft. Written from data/SITUATIONS.md (S02), data/HOW_WE_WORK.md (6. A guest
# cannot get into the flat) and documentation/user-scenarios.md (1. Late arrival,
# and the door won't open). Words follow GLOSSARY.md.
#
# Tags say where a scenario runs once a runner is chosen:
#   @casework  through casework.handle(event), with the scripted agent and the
#              simulated locks adapter, no browser
#   @e2e       also in a real browser, one person per browser context
#   @wip       casework (package 4) and locks (package 8) are not built yet
#
# Lines starting with "Open question" need an answer from Arbio's mentors.

@S02 @wip
Feature: Late arrival, and the door won't open

  Daniel flies in from Lagos and checks in late at Lindenhof Studio 11 with
  self check-in. One personal code opens the courtyard gate, the house door and
  the apartment door. The apartment door has a smart lock that runs on
  batteries, and that battery is about to die.

  Menagerio should get Daniel inside without a person when it can, and keep the
  night phone free for what only a person can do.

  Background:
    Given the snapshot data of Saturday 28 November 2026 is loaded
    And Daniel Okafor has a current reservation "rsv-198d6c3f0eda" in Lindenhof Studio 11 "unt-04d1cfc2733a"
    And his stay runs from 28 November, check-in 15:00, to 1 December, check-out 11:00
    And his check-in steps are the courtyard gate, the front building door and the apartment door
    And the apartment door has the smart lock "Lindenhof 11"
    And Sophie Wendt is on call for Property Management Berlin
    And Marek Nowak is on the night phone for Guest Communication

  Rule: A lock that will die before an arrival gets a job before the guest is stuck

    @casework @e2e
    Scenario: The lock battery is changed before Daniel arrives
      Given it is Saturday 28 November 2026 at 18:30 in Berlin
      And Daniel arrives tonight at about 23:30
      When the smart lock "Lindenhof 11" reports battery critical at 5%
      Then a case is opened for Daniel's stay
      And Property Management Berlin gets an urgent job "Change lock batteries" for Lindenhof Studio 11
      And the job says the guest arrives at 23:30 and it must be done before then
      And Sophie sees the job on her field route in the management app
      And Guest Communication sees the case and the job in the admin dashboard
      And Daniel is not told anything, because nothing has gone wrong for him yet
      When Sophie marks "I'm here" on the job
      And Sophie reports the job done
      Then the job is done
      And the case timeline shows battery critical, job opened, job done

    # Open question: the lock already reports 9% at 10:00. Should a low level,
    # not only a critical one, open the job on the morning of an arrival?

    @casework
    Scenario: Daniel's later arrival time moves the deadline
      Given the job "Change lock batteries" is open and due before 23:30
      And it is Saturday 28 November 2026 at 22:10 in Berlin
      When Daniel writes "Flight delayed, I will be there around 23:40."
      Then the agent thanks Daniel and confirms that a late arrival is fine
      And the job still has to be done before Daniel arrives

  Rule: A guest who is stuck at the door is let in without a person when possible

    @casework @e2e
    Scenario: The lock is reachable, so the agent opens the door remotely
      Given it is Saturday 28 November 2026 at 23:47 in Berlin
      And Daniel is signed in to the guest app
      And the smart lock "Lindenhof 11" is reachable
      When Daniel writes "The door of the apartment does not open. The keypad blinks red."
      Then the agent opens the apartment door remotely
      And the unlock is recorded with who asked, which door and that it worked
      And the agent asks Daniel to confirm that he is inside
      When Daniel writes "I'm in, thanks"
      Then the case shows that Daniel is inside
      And no person had to step in

    @casework @e2e
    Scenario: The lock is not reachable, so Daniel gets the backup key
      Given it is Saturday 28 November 2026 at 23:46 in Berlin
      And the courtyard gate and the front building door opened with Daniel's code
      And the keypad of "Lindenhof 11" reports "code entered, lock not reachable"
      When Daniel writes "The door of the apartment does not open. The keypad blinks red. I am standing in the staircase with my suitcase."
      Then the agent does not try to open the door remotely again
      And the agent gives Daniel the key box code in the guest app
      And the agent tells Daniel the key box is in the bike room, on the left side of the courtyard
      And a job "Backup key must go back" is opened for Lindenhof Studio 11
      And Marek is told on the night phone, with the case and what was done
      And the case stays open until Daniel confirms that he is inside

    # Open question: which team owns "Backup key must go back"? HOW_WE_WORK.md
    # says the cleaning partner checks the key at the next cleaning.
    # Open question: the house manual says the bike room is unlocked during the
    # day. Is it open at 23:46?

    @casework
    Scenario: The backup key job stays open until the key is back
      Given Daniel used the backup key to get in
      And the job "Backup key must go back" is open
      When the cleaning partner finishes the departure cleaning on 1 December
      And the key is not reported back in the key box
      Then the job "Backup key must go back" is still open

    @casework @e2e
    Scenario: Nothing gets Daniel in, so a person takes over
      Given the smart lock "Lindenhof 11" is not reachable
      And the agent gave Daniel the key box code
      When Daniel writes that the backup key does not open the door either
      Then the agent hands the case to a person
      And the case is in Marek's "Needs you" in the admin dashboard
      And the handover note says what the agent already tried: the remote unlock, the lock not reachable, the key box code
      And Daniel is told that a person from the team is taking over
      And Marek does not have to ask Daniel anything the agent already knows

    # From HOW_WE_WORK.md 6: Property Management on call, a locksmith or a move
    # to another flat come next, and a move must be offered. That is a person's
    # decision and is not in this draft.

    @casework
    Scenario: A call to the guest line goes to a person, not to a door code
      Given it is Saturday 28 November 2026 at 23:52 in Berlin
      When Daniel calls the guest line
      Then the call is forwarded to Marek on the night phone
      And the caller gets no door code until Marek has verified who is calling

  Rule: Doors are opened remotely only within strict limits

    # These limits are enforced in code, not only in the agent's instructions.
    # The edges of each limit are unit tests; these examples cross each one once.

    @casework
    Scenario Outline: <who> asks to open <door> at <when>
      Given the smart lock of that door is reachable
      When <who> asks the agent to open <door> at <when>
      Then the door <result>

      Examples:
        | who                                   | door                                 | when                        | result                               |
        | Daniel, signed in to the guest app    | the apartment door of Studio 11      | Saturday 28 November, 23:47 | is opened                            |
        | Daniel, signed in to the guest app    | the apartment door of Studio 11      | Saturday 28 November, 14:00 | stays shut, his stay starts at 15:00 |
        | Daniel, signed in to the guest app    | the apartment door of Studio 11      | Tuesday 1 December, 11:30   | stays shut, his stay ended at 11:00  |
        | Daniel, signed in to the guest app    | the apartment door of Balcony 21     | Saturday 28 November, 23:47 | stays shut, it is not on his stay    |
        | an unverified contact on the phone    | the apartment door of Studio 11      | Saturday 28 November, 23:47 | stays shut, and a person is told     |

    @casework
    Scenario: After too many remote unlocks in one stay, a person decides
      Given Daniel has had the most remote unlocks allowed for one stay
      When Daniel asks the agent to open the apartment door again
      Then the door stays shut
      And the request goes to a person
      And the earlier unlocks are listed in the case

    # Open question: how many remote unlocks per stay is "a few"?

  # What can follow, at 00:40: Daniel writes that it is very cold and the shower
  # has no hot water. That is the work on the central heating of the same front
  # building (S04), and it becomes its own case, not part of this one.
  # (user-scenarios.md points to S01 here, but S01 is Loft 31's own gas boiler.)
