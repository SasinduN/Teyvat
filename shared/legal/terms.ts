import type { LegalText } from './document';

/**
 * The terms. Only two things here come from the site itself: an enquiry or request isn't a
 * confirmed booking, and prices are confirmed in writing. Everything else is the client's to
 * decide, so it stays a question until they answer. Never write a policy they haven't given.
 */
export const termsText: LegalText = (brand) => ({
  updated: '2026-12-27',
  intro: `These terms cover using this site and asking ${brand.name} to plan a trip or a ride.`,
  sections: [
    {
      id: 'who-we-are',
      heading: 'Who we are',
      blocks: [
        `This site is run by ${brand.legalName}. Our contact details are at the foot of every page.`,
        { confirm: "What is the company's full registered name, registration number and registered address, and does it hold a Sri Lankan tourism licence (if so, which number)?" }
      ]
    },
    {
      id: 'requests',
      heading: 'An enquiry is not a booking',
      blocks: [
        'Sending an enquiry, a booking request or a WhatsApp message asks us to plan something for you. It does not reserve a tour, a vehicle, a room or a date, and it does not commit you to anything.',
        'A booking request starts as pending. It is confirmed only when we tell you so in writing, after checking availability and agreeing the price with you.'
      ]
    },
    {
      id: 'prices',
      heading: 'Prices',
      blocks: [
        'The price of your trip is the one we confirm to you in writing, not a figure shown on this site.',
        { confirm: 'What does a confirmed price include and leave out (for example entrance fees, meals, fuel, driver accommodation, taxes), and in which currency?' }
      ]
    },
    {
      id: 'payment',
      heading: 'Payment and deposits',
      blocks: [{ confirm: 'Do you take a deposit? How much, when is the rest due, and how can travellers pay?' }]
    },
    {
      id: 'cancelling',
      heading: 'If you cancel',
      blocks: [{ confirm: 'What happens when a traveller cancels: up to when is it free, and what is charged after that?' }]
    },
    {
      id: 'refunds',
      heading: 'Refunds',
      blocks: [{ confirm: 'When do you give refunds, how are they paid, and how long do they take?' }]
    },
    {
      id: 'changes',
      heading: 'Changes and delays',
      blocks: [
        { confirm: 'What happens if a traveller wants to change a confirmed trip, or arrives late (for example a delayed flight)? Is there a waiting time or an extra charge?' },
        { confirm: 'What do you offer if you have to change or cancel a trip yourselves (weather, road closures, a vehicle problem)?' }
      ]
    },
    {
      id: 'responsibility',
      heading: 'Insurance and responsibility',
      blocks: [
        { confirm: 'Do travellers need their own travel insurance? What insurance do you and your vehicles have?' },
        { confirm: 'What are you responsible for, and what are you not responsible for (for example hotels or activities run by others, or lost belongings)? A lawyer should check this answer.' }
      ]
    },
    {
      id: 'law',
      heading: 'Law and complaints',
      blocks: [
        { confirm: 'Which country’s law applies to a booking (Sri Lanka?), and how should a traveller make a complaint?' }
      ]
    }
  ]
});
