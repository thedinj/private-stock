import type { DomainKind } from "@private-stock/core";

/**
 * The line on the jumbotron's wall (§14): a greeting that knows exactly what is going on and
 * politely pretends not to.
 *
 * A voice a room. The Parlour is the family room -- warm, a bit daft. The Game Room ribs a
 * player about their highlights. The Cellar is a butler who has seen it all and thinks less of
 * you for it: every line is faintly disapproving or dry, never a plain welcome. It implies and never
 * says, so each line stays deniable, and none names a film, a person or a tag: a glance over
 * somebody's shoulder learns nothing. All it knows is the
 * clock, the calendar and the sort of screen: no name, no memory of the last visit.
 *
 * Edit freely. A line with no conditions can turn up any time; one with conditions only when every
 * one of them holds, and is then likelier than the rest (`pickGreeting`).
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

/** The screens worth a remark. Anything between -- a tablet, a laptop -- is `null`. */
type Device = "phone" | "bigScreen";

type Greeting = {
    text: string;
    when?: PartOfDay[];
    /** Days of the week, 0 for Sunday, as `Date.getDay` counts. */
    days?: number[];
    /** Months, 1 for January. Seasons are the northern hemisphere's. */
    months?: number[];
    device?: Device;
    /**
     * An occasion: first and last day, "MM-DD", both included, within one year. With `days` it
     * finds a holiday that moves: the Thursday in 11-22 to 11-28 is Thanksgiving.
     */
    dates?: [string, string];
    /** An exact moment, "HH:MM": from the first, up to but not including the second. */
    between?: [string, string];
};

const FRIDAY = 5;
const WEEKEND = [0, 6];
const WEEKDAYS = [1, 2, 3, 4, 5];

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
        { text: "Again? No, no. Come in." },
        { text: "We'd say we're surprised." },
        { text: "Browsing for research purposes. Noted." },
        { text: "The research continues. No findings as yet." },
        { text: "The usual? Don't answer that." },
        { text: "Strictly for the plot, of course." },
        { text: "Some say there's a plot. Nobody's checked." },
        { text: "No questions asked. Several assumed." },
        { text: "We're not judging. We're counting." },
        { text: "We had such hopes for you." },
        { text: "There are museums, you know." },
        { text: "You could have learned the piano by now." },
        { text: "Other people collect stamps." },
        { text: "You have other hobbies. We've read about them." },
        { text: "All this storage, and not one spreadsheet." },
        { text: "Catalogued, cross-referenced, and never to be mentioned." },
        { text: "A serious collection. We use the word loosely." },
        { text: "You have a type. We have the charts." },
        { text: "Ah, the connoisseur. We're told that's the word." },
        { text: "The sommelier has asked not to be involved." },
        { text: "Do let us know if anyone finishes a sentence." },
        { text: "The dialogue, we understand, is not the draw." },
        { text: "Do wipe that look off your face." },
        { text: "Both hands on the banister, please." },
        { text: "Shut the door. For all our sakes." },
        { text: "Should anyone ask, you're checking the boiler." },
        { text: "The house upstairs thinks well of you. Imagine." },
        { text: "The cellar has seen things. So have you." },
        { text: "We continue to withhold comment." },
        { text: "Five minutes, you'll be telling yourself." },
        { text: "Hydrate. It's the least you can do." },
        { text: "Up late. Reading, presumably.", when: ["lateNight"] },
        { text: "Nothing good happens at this hour. And yet.", when: ["lateNight"] },
        { text: "Can't sleep? Yes, this should help. Obviously.", when: ["lateNight"] },
        { text: "Tomorrow's you has lodged a complaint.", when: ["lateNight"] },
        { text: "Everyone else is asleep. We envy them.", when: ["lateNight"] },
        { text: "Some people go jogging.", when: ["earlyMorning"] },
        { text: "Before breakfast. Goodness.", when: ["earlyMorning"] },
        { text: "The sun is barely up. It has regrets.", when: ["earlyMorning"] },
        { text: "Mid-morning. Bold of you.", when: ["morning"] },
        { text: "It's a bit early for the cellar. Isn't it?", when: ["morning"] },
        { text: "Working from home, is it?", when: ["morning", "afternoon"], days: WEEKDAYS },
        { text: "Most people have a sandwich.", when: ["lunch"] },
        { text: "Lunch. That's what we're calling it.", when: ["lunch"] },
        { text: "Long meeting, was it?", when: ["afternoon"], days: WEEKDAYS },
        { text: "Broad daylight. Well, well.", when: ["afternoon"] },
        { text: "It's lovely out. We mention it for form's sake.", when: ["afternoon"] },
        { text: "Dinner first, one hopes.", when: ["evening"] },
        { text: "An evening in. With company, in a manner of speaking.", when: ["evening"] },
        { text: "There's a perfectly good book by the bed.", when: ["night"] },
        { text: "One more and then bed. Sure.", when: ["night"] },
        { text: "An early night, you said.", when: ["night"] },
        { text: "Friday night. Big plans, clearly.", when: ["evening", "night"], days: [FRIDAY] },
        {
            text: "Saturday night. The town will manage without you.",
            when: ["evening", "night"],
            days: [6],
        },
        { text: "Sunday service, of a sort.", days: [0] },
        { text: "On a Sunday, too.", days: [0] },
        { text: "The whole weekend, and here you are.", days: WEEKEND },
        { text: "Monday. We'll allow it.", days: [1] },
        { text: "It's Wednesday. There isn't even an excuse.", days: [3] },

        /* Seasons */
        { text: "Cold out. That's your story, and it's a good one.", months: [12, 1, 2] },
        { text: "Spring. Other people are opening windows.", months: [3, 4, 5] },
        { text: "It's glorious out. So we hear.", months: [6, 7, 8] },
        { text: "The nights are drawing in. How convenient.", months: [9, 10, 11] },

        /* Occasions */
        { text: "A new year. The resolution lasted well.", dates: ["01-01", "01-01"] },
        { text: "New year, new you. Same cellar.", dates: ["01-01", "01-03"] },
        { text: "Valentine's Day. Table for one.", dates: ["02-14", "02-14"] },
        { text: "How romantic.", dates: ["02-14", "02-14"] },
        { text: "An extra day, and this is what you did with it.", dates: ["02-29", "02-29"] },
        { text: "April Fools'. We'd make a joke, but here you are.", dates: ["04-01", "04-01"] },
        { text: "Mother's Day. Do call her. Not from here.", dates: ["05-08", "05-14"], days: [0] },
        { text: "The fireworks are outside, traditionally.", dates: ["07-04", "07-04"] },
        { text: "Halloween. And you came as yourself. Brave.", dates: ["10-31", "10-31"] },
        { text: "Thanksgiving. We shan't ask for what.", dates: ["11-22", "11-28"], days: [4] },
        { text: "Somebody is making a list. We've sent ours.", dates: ["12-24", "12-24"] },
        { text: "Christmas Day. The family's upstairs, one assumes.", dates: ["12-25", "12-25"] },
        { text: "Peace on earth. And whatever this is.", dates: ["12-25", "12-25"] },
        { text: "Seeing the year out in style, we see.", dates: ["12-31", "12-31"] },

        /* Screens */
        { text: "On the small screen. Discreet, or in a hurry.", device: "phone" },
        { text: "We trust you're not on the bus.", device: "phone" },
        {
            text: "On your phone, at lunch. We do hope you're alone.",
            device: "phone",
            when: ["lunch"],
        },
        {
            text: "Under the covers, with the brightness down. Subtle.",
            device: "phone",
            when: ["night", "lateNight"],
        },
        { text: "On the big monitor. No shame at all, then.", device: "bigScreen" },
        { text: "All that screen. It was for spreadsheets, you said.", device: "bigScreen" },

        /* Exact moments */
        { text: "Midnight. We'd hoped you'd turn into a pumpkin.", between: ["00:00", "00:10"] },
        {
            text: "Three in the morning. Even the boiler's gone to bed.",
            between: ["03:00", "03:20"],
        },
        {
            text: "Nine sharp. If only it were for work.",
            between: ["09:00", "09:10"],
            days: WEEKDAYS,
        },
        { text: "Five minutes to five. So close.", between: ["16:55", "17:00"], days: WEEKDAYS },
        {
            text: "Straight home, then. Not even a coat off.",
            between: ["17:30", "17:50"],
            days: WEEKDAYS,
        },
    ],
};

const partOf = (hour: number): PartOfDay =>
    (Object.keys(PARTS) as PartOfDay[]).find(
        (part) => hour >= PARTS[part][0] && hour < PARTS[part][1]
    )!;

const twoDigits = (value: number) => String(value).padStart(2, "0");

/** A finger on something hand-sized, or a mouse on a window wider than most desks have. */
export const currentDevice = (): Device | null => {
    if (window.matchMedia("(pointer: coarse)").matches) {
        return Math.min(window.screen.width, window.screen.height) < 600 ? "phone" : null;
    }

    return window.innerWidth >= 2200 ? "bigScreen" : null;
};

/** What a condition adds to a line's odds; an occasion or an exact moment is soon gone. */
const COMMON = 2;
const RARE = 12;

const weightOf = ({ when, days, months, device, dates, between }: Greeting): number =>
    1 +
    COMMON * [when, days, months, device].filter(Boolean).length +
    RARE * [dates, between].filter(Boolean).length;

/**
 * One line for this room at this moment. A line whose conditions hold is weighted by how many it
 * has -- a Friday-evening line beats an evening line beats a line for any time -- so the moment
 * shows through often without the any-time lines going quiet. Christmas Day or five to five weighs
 * far more: there is little chance to see it.
 */
export const pickGreeting = (
    domain: DomainKind,
    now: Date,
    device: Device | null,
    random: () => number = Math.random
): string => {
    const part = partOf(now.getHours());
    const day = now.getDay();
    const month = now.getMonth() + 1;
    const date = `${twoDigits(month)}-${twoDigits(now.getDate())}`;
    const time = `${twoDigits(now.getHours())}:${twoDigits(now.getMinutes())}`;
    const fitting = GREETINGS[domain].filter(
        (line) =>
            (!line.when || line.when.includes(part)) &&
            (!line.days || line.days.includes(day)) &&
            (!line.months || line.months.includes(month)) &&
            (!line.device || line.device === device) &&
            (!line.dates || (date >= line.dates[0] && date <= line.dates[1])) &&
            (!line.between || (time >= line.between[0] && time < line.between[1]))
    );
    let roll = random() * fitting.reduce((sum, line) => sum + weightOf(line), 0);

    for (const line of fitting) {
        roll -= weightOf(line);

        if (roll < 0) return line.text;
    }

    return fitting[fitting.length - 1].text;
};
