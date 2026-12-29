import type { LegalText } from './document';

/**
 * The terms. The site itself shows only that an enquiry or request isn't a confirmed booking.
 * The rest is the client's word, or our recommendation they still have to agree to (listed in
 * PR `feat/legal-answers`). Never write a policy they haven't given: leave it a question.
 *
 * The company has no tourism licence yet: say nothing that suggests one (`licence-claims.test`).
 */
export const termsText: LegalText = (brand) => ({
  updated: '2026-12-29',
  intro: `These terms cover using this site and asking ${brand.name} to plan a trip or a ride.`,
  sections: [
    {
      id: 'who-we-are',
      heading: 'Who we are',
      blocks: [
        `This site is run by ${brand.legalName}. Our contact details are at the foot of every page.`,
        { confirm: "What is the company's full registered name, registration number and full postal address?" },
        'Your trip may be carried out by a partner driver or company instead of us, and we earn a fee for arranging it.'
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
        'Our prices are in US dollars (USD). The price of your trip is the one in our written quote, not a figure shown on this site, and the quote says what it includes.',
        'Usually included: the vehicle, driver, fuel, tolls and parking.',
        'Not included unless the quote says so: entrance fees, meals, hotels, flights, visas and tips.'
      ]
    },
    {
      id: 'payment',
      heading: 'Payment and deposit',
      blocks: ['Once your booking is confirmed, you pay a deposit of 50% of the price. You pay the other half after the trip. We agree the payment method with you on WhatsApp.']
    },
    {
      id: 'cancelling',
      heading: 'If you cancel',
      blocks: ['Cancelling is free until you pay the deposit. If you cancel after that, we keep 25% of the deposit and refund the rest of it.']
    },
    {
      id: 'changes',
      heading: 'Changes and late flights',
      blocks: ['Changing a confirmed trip is free if a vehicle is available. If your flight is late, we do not charge for waiting.']
    },
    {
      id: 'we-cancel',
      heading: 'If we cancel',
      blocks: ['If we have to cancel your trip, we refund everything you have paid, or move the trip to another date if you prefer.']
    },
    {
      id: 'refunds',
      heading: 'Refunds',
      blocks: ['We send refunds within 2 to 3 working days. Your bank may take longer to show the money.']
    },
    {
      id: 'responsibility',
      heading: 'Insurance and responsibility',
      blocks: [
        'We advise you to have your own travel insurance.',
        { confirm: "Does the vehicles' insurance cover paying passengers, both for your own vehicles and for partner drivers' vehicles?" },
        'We are responsible for the services we provide or arrange, and we provide them with reasonable care. We are not responsible for events outside our control, such as weather, road closures or strikes, or for things you buy directly from others.',
        'Nothing in these terms limits our responsibility for injury or death caused by negligence.'
      ]
    },
    {
      id: 'law',
      heading: 'Law and complaints',
      blocks: [
        'Sri Lankan law applies to these terms. This does not take away any rights you have under the consumer law of the country you live in.',
        'To complain, write to the email address at the foot of this page. We answer within 7 days.'
      ]
    }
  ]
});
