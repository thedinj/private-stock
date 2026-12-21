import type { DomainKind } from "@private-stock/core";

/**
 * The line on the jumbotron's wall (§14): a greeting that knows exactly what is going on and
 * politely pretends not to.
 *
 * A voice a room. The Parlour is the family room -- warm, a bit daft. The Game Room ribs a
 * player about their highlights. The Cellar is coy: it can lean bolder, but every line has to
 * stay deniable, and none names a film, a person or a
 * tag, so a glance over somebody's shoulder learns nothing. All it knows is the clock: no name,
 * no memory of the last visit.
 *
 * Edit freely. A line with no `when` and no `days` can turn up any time; one with conditions only
 * when they hold, and is then likelier than the rest (`pickGreeting`).
 */

/** Parts of the day, by the hour they start: [start, end) in local time. */
const PARTS = {
    lateNight: [0, 5],
    earlyMorning: [5, 9],
    morning: [9, 12],
    lunch: [12, 14],
    afternoon: [14, 18],
    evening: [18, 22],
    night: [22, 24],
} as const;

type PartOfDay = keyof typeof PARTS;

type Greeting = {
    text: string;
    when?: PartOfDay[];
    /** Days of the week, 0 for Sunday, as `Date.getDay` counts. */
    days?: number[];
};

const FRIDAY = 5;
const WEEKEND = [0, 6];

const GREETINGS: Record<DomainKind, Greeting[]> = {
    family: [
        { text: "Oh, it's you. Good." },
        { text: "Pull up a chair." },
        { text: "The good seats are free." },
        { text: "Popcorn's on you." },
        { text: "What are we watching?" },
        { text: "Shoes off. Feet up." },
        { text: "Snacks first. Then decide." },
        { text: "The remote's under a cushion. Probably." },
        { text: "Kettle's on." },
        { text: "Settle in." },
        { text: "Pick something. No pressure. Some pressure." },
        { text: "Hello, you." },
        { text: "Everyone's favourite room." },
        { text: "Same sofa, new adventure." },
        { text: "Somebody's been busy with the camera." },
        { text: "Ah. The archivist returns." },
        { text: "Mind the crumbs." },
        { text: "All the old favourites, present and correct." },
        { text: "Past bedtime. We won't tell.", when: ["lateNight"] },
        { text: "Can't sleep either?", when: ["lateNight"] },
        { text: "Up with the birds.", when: ["earlyMorning"] },
        { text: "Cartoons before breakfast? Classic.", when: ["earlyMorning"] },
        { text: "Morning. Coffee first?", when: ["earlyMorning", "morning"] },
        { text: "A morning show. How civilised.", when: ["morning"] },
        { text: "Lunch and a show. Excellent planning.", when: ["lunch"] },
        { text: "Afternoon. Perfect time for a nap. Or this.", when: ["afternoon"] },
        { text: "Home early?", when: ["afternoon"] },
        { text: "Evening. Lights down, volume up.", when: ["evening"] },
        { text: "Long day? Sit down.", when: ["evening"] },
        { text: "One more, then bed. Famous last words.", when: ["night"] },
        { text: "Bedtime story?", when: ["night"] },
        { text: "Friday night. Film night.", when: ["evening", "night"], days: [FRIDAY] },
        {
            text: "Morning. Cartoons are a valid life choice.",
            when: ["earlyMorning", "morning"],
            days: [0],
        },
        { text: "Nothing on the calendar but this.", days: WEEKEND },
        { text: "Weekend rules apply.", days: WEEKEND },
        { text: "Monday. Be gentle with yourself.", days: [1] },
    ],
    games: [
        { text: "Player one has entered the room." },
        { text: "Welcome back. Your save file missed you." },
        { text: "GG. Probably." },
        { text: "Press start to continue." },
        { text: "Every clip here is skill. Officially." },
        { text: "Lag was definitely a factor." },
        { text: "The highlights. Not the other bits." },
        { text: "No deaths were recorded. Allegedly." },
        { text: "Respawned, I see." },
        { text: "Achievement unlocked: showed up." },
        { text: "Clutch or kick? Let's review the tape." },
        { text: "Your teammates have been told nothing." },
        { text: "The replay is kinder than the match was." },
        { text: "We cut the rage-quit. You're welcome." },
        { text: "Loading something legendary." },
        { text: "Just one more. As always." },
        { text: "Who needs sleep when there are frames?", when: ["lateNight"] },
        { text: "It's late. The lobby's still full, somehow.", when: ["lateNight", "night"] },
        { text: "Morning grind. Commendable.", when: ["earlyMorning", "morning"] },
        { text: "A lunchtime match. Risky.", when: ["lunch"] },
        { text: "Afternoon session. Hydrated? Good.", when: ["afternoon"] },
        { text: "Prime time. Queue up.", when: ["evening"] },
        { text: "One more round, then bed. Sure.", when: ["night"] },
        { text: "Friday night. Ranked, presumably.", when: ["evening", "night"], days: [FRIDAY] },
        { text: "Weekend. Clear the schedule.", days: WEEKEND },
        { text: "Monday. The patch notes can wait.", days: [1] },
    ],
    cellar: [
        { text: "Oh. It's you." },
        { text: "We weren't expecting anyone. Obviously." },
        { text: "Welcome back. We didn't touch anything." },
        { text: "Right this way. Mind the step." },
        { text: "Browsing for research purposes. Noted." },
        { text: "The usual? Don't answer that." },
        { text: "We'll keep the lights low." },
        { text: "Ah, a connoisseur." },
        { text: "Shut the door behind you." },
        { text: "What happens in the cellar, et cetera." },
        { text: "Your discretion is, as ever, appreciated." },
        { text: "Strictly for the plot, of course." },
        { text: "Some say there's a plot. Nobody's checked." },
        { text: "Hydrate." },
        { text: "No questions asked. Several assumed." },
        { text: "A fine vintage tonight." },
        { text: "Pace yourself." },
        { text: "We tidied up. Mostly." },
        { text: "Take your time. Or don't." },
        { text: "Curious? Thought so." },
        { text: "Everything's exactly where you left it." },
        { text: "Nothing to see here. Well. Lots, actually." },
        { text: "Long time no see. Relatively." },
        { text: "Up late. Reading, presumably.", when: ["lateNight"] },
        { text: "Can't sleep? Hm.", when: ["lateNight"] },
        { text: "Shh. Everyone else is asleep.", when: ["lateNight", "night"] },
        { text: "The night is young. Debatably.", when: ["lateNight"] },
        { text: "Early start. Admirable, in its way.", when: ["earlyMorning"] },
        { text: "Before breakfast? Bold.", when: ["earlyMorning"] },
        { text: "Mid-morning. Very productive of you.", when: ["morning"] },
        { text: "Working from home, is it?", when: ["morning", "afternoon"] },
        { text: "On your lunch break. Respect.", when: ["lunch"] },
        { text: "Long meeting, was it?", when: ["afternoon"] },
        { text: "Evening. Dim the lights?", when: ["evening"] },
        { text: "Long day? Unwind.", when: ["evening"] },
        { text: "Bedtime viewing. Very wholesome.", when: ["night"] },
        { text: "One more and then bed. Sure.", when: ["night"] },
        { text: "Friday night. Big plans, clearly.", when: ["evening", "night"], days: [FRIDAY] },
        { text: "Sunday service, of a sort.", days: [0] },
        { text: "Weekend. No alarms.", days: WEEKEND },
        { text: "Monday. Understandable.", days: [1] },

        /* Grok's contributions */
        { text: "Sleep can wait. Apparently.", when: ["lateNight"] },
        { text: "The morning has been postponed.", when: ["morning"] },
        { text: "A brief intermission. Or the main event.", when: ["lunch"] },
        { text: "The afternoon has developed complications.", when: ["afternoon"] },
        { text: "Twilight. Suitable conditions.", when: ["evening"] },
        { text: "The day is concluding. This is not.", when: ["night"] },
        { text: "The materials require no introduction." },
        { text: "The door was already closed." },
        { text: "We continue to withhold comment." },
        { text: "The good material remains available." },
        { text: "The usual viewing material, then." },
        { text: "Hydrate. Seriously." },
        { text: "The cellar has seen things. So have you." },
    ],
};

const partOf = (hour: number): PartOfDay =>
    (Object.keys(PARTS) as PartOfDay[]).find(
        (part) => hour >= PARTS[part][0] && hour < PARTS[part][1]
    )!;

/**
 * One line for this room at this moment. A line whose conditions hold is weighted by how many it
 * has -- a Friday-evening line beats an evening line beats a line for any time -- so the moment
 * shows through often without the any-time lines going quiet.
 */
export const pickGreeting = (
    domain: DomainKind,
    now: Date,
    random: () => number = Math.random
): string => {
    const part = partOf(now.getHours());
    const day = now.getDay();
    const fitting = GREETINGS[domain].filter(
        (line) =>
            (!line.when || line.when.includes(part)) && (!line.days || line.days.includes(day))
    );
    const weight = (line: Greeting) => 1 + 2 * (Number(!!line.when) + Number(!!line.days));
    let roll = random() * fitting.reduce((sum, line) => sum + weight(line), 0);

    for (const line of fitting) {
        roll -= weight(line);

        if (roll < 0) return line.text;
    }

    return fitting[fitting.length - 1].text;
};
