import type { LegalText } from './document';

/**
 * The privacy policy. It says what the code does, so a change to what's collected, stored,
 * deleted or sent elsewhere changes this text in the same pull request, with its date:
 *
 *   enquiries       server/src/routes/inquiries.ts, shared/inquiry-schema.ts
 *   bookings        server/src/routes/bookings.ts, server/src/bookings/notifications.ts
 *   ride drafts     shared/ride-whatsapp.ts
 *   newsletter      server/src/routes/newsletter.ts
 *   retention       server/src/auth/sweep.ts (`legal.test` compares the periods)
 *   browser storage src/lib/theme.ts, wishlist.ts, planner.ts, ScrollRestorer.tsx
 *   other hosts     shared/image-hosts.ts, shared/map-tiles.ts
 *   ads             src/lib/meta-pixel.ts, src/lib/consent.ts, shared/campaign.ts
 *
 * Not from the code: how WhatsApp chats, partner drivers and privacy requests are handled is
 * the client's word, or our recommendation they still have to agree to (listed in PR `feat/legal-answers`).
 */
export const privacyText: LegalText = (brand) => ({
  updated: '2026-12-29',
  intro: `This page explains what ${brand.name} collects when you use this site, why, how long we keep it, and how to have it deleted.`,
  sections: [
    {
      id: 'who-we-are',
      heading: 'Who we are',
      blocks: [
        `This site is run by ${brand.legalName}, which decides how the information described here is used. Our contact details are at the foot of every page.`,
        { confirm: "What is the company's full registered name, registration number and full postal address?" }
      ]
    },
    {
      id: 'what-you-send-us',
      heading: 'What you send us',
      blocks: [
        'You can read the whole site without giving us your name or signing up. We collect these details only when you send them:',
        {
          list: [
            'Enquiry form: your name, email address, phone number if you give one, how many are travelling, your dates, what you are asking about, and your message.',
            'Tour booking request: your name, email address, phone number, pickup place, stops, drop-off place, dates and times, number of passengers, chosen vehicle and notes.',
            'Newsletter: your email address and when you signed up.'
          ]
        },
        'We use these details to answer you and to plan and run your trip, and the newsletter address to send you the newsletter. We add our own notes and a status to an enquiry, and keep a history of changes to a booking request.'
      ]
    },
    {
      id: 'location',
      heading: 'Your location',
      blocks: [
        'The booking forms have a button that fills in your current location as the pickup place. We read your location only when you press it, once, and we never track you.',
        'If you send a tour booking request after using the button, we store the GPS coordinates with that request. In the ride form, the coordinates go into the WhatsApp message you review and send yourself; this site does not store them.'
      ]
    },
    {
      id: 'whatsapp',
      heading: 'WhatsApp',
      blocks: [
        'The WhatsApp button and the ride form open WhatsApp with a draft message. Nothing is sent until you press Send there. After that, WhatsApp (a Meta company) handles the message under its own privacy policy, and we receive it with your phone number and your WhatsApp profile.',
        'Only the owner reads these chats. We delete a chat 12 months after its last message.'
      ]
    },
    {
      id: 'collected-automatically',
      heading: 'What is collected automatically',
      blocks: [
        'To stop spam and abuse, we record the IP address behind each form submission and booking session, and delete it after about 24 hours. It is not linked to your enquiry or request.',
        'Our hosting and network providers handle the IP address of every visit in order to deliver the site. Our own error logs do not contain what you type into a form.',
        'If you came from an advert or link of ours that carries campaign labels (for example, which advert it was), we keep those labels with the enquiry or tour booking request you send, to see which adverts work. The labels name the advert, not you.'
      ]
    },
    {
      id: 'advertising',
      heading: 'Advertising',
      blocks: [
        'We advertise on Facebook and Instagram. To see which adverts work, we may ask to use the Meta Pixel, a tool from Meta. It loads only if you press Accept. If you press Decline, or do not answer, nothing is sent to Meta.',
        'If you accept, Meta receives the address of each page you open here, your IP address, details of your browser, its own cookies, and whether you sent an enquiry or a tour booking request or opened WhatsApp. We never send Meta your name, email address, phone number or anything you type. Meta can link this to your Facebook or Instagram account and uses it under its own privacy policy.',
        'You can change your answer at any time with Cookie settings at the foot of the page. If you decline after accepting, we delete the Meta cookies on this site.'
      ]
    },
    {
      id: 'cookies',
      heading: 'Cookies and browser storage',
      blocks: [
        'We set one cookie ourselves, and only when you open the tour booking form. It lasts 30 days and lets your browser, and nobody else, see the requests you sent. Our staff have a separate sign-in cookie.',
        'If you accept advertising cookies, the Meta Pixel sets up to two more, called _fbp and _fbc, which last up to 90 days.',
        'Your browser also keeps a few things for the site. They stay on your device, and you can clear them in your browser settings:',
        {
          list: [
            'your choice of light or dark theme;',
            'your answer about advertising cookies;',
            'the campaign labels described above, until you close the tab;',
            'your wishlist, which we see only if you send it to us in an enquiry;',
            'the trip choices you save in the planner;',
            'how far you had scrolled on each page, until you close the tab.'
          ]
        }
      ]
    },
    {
      id: 'who-else',
      heading: 'Who else handles your information',
      blocks: [
        'We use these companies to run the site. Each receives only what its job needs:',
        {
          list: [
            'Railway hosts the site and its database, where enquiries, booking requests and newsletter addresses are stored.',
            'Cloudflare carries traffic to the site and stores our photos.',
            'Resend sends our emails. A booking email contains your email address, the booking reference and its status. The alert we get about a new enquiry contains none of your details.',
            'CARTO, or OpenStreetMap, provides the map pictures. Your browser loads them directly, so they see your IP address when you open a page with a map.',
            'Meta receives what is described under Advertising, only if you accept.',
            'Unsplash provides some of the photos. Your browser loads those directly too.'
          ]
        },
        'Links to other sites, such as Google Maps and our social media pages, take you to services with their own policies.',
        { confirm: "In which country or region is the site's hosting (Railway) set up?" }
      ]
    },
    {
      id: 'partner-drivers',
      heading: 'Partner drivers',
      blocks: [
        'Your trip may be carried out by a partner driver or company instead of us, and we earn a fee for arranging it.',
        'We pass your details on only after you confirm the trip, only to the driver or partner doing it, and only what the trip needs: your name, phone number, pickup place and time, number of passengers and flight number. They may not use them for anything else.'
      ]
    },
    {
      id: 'how-long',
      heading: 'How long we keep it',
      blocks: [
        {
          list: [
            'Closed enquiries: deleted 12 months after we close them.',
            'Enquiries marked as spam: deleted after 30 days.',
            'Booking requests that were completed, declined or cancelled: deleted 12 months after their last change, with their history.',
            'Enquiries still open, and booking requests still pending or confirmed: deleted 12 months after their last change, or 12 months after the travel dates if those are later.',
            'WhatsApp chats: deleted 12 months after the last message.',
            'Newsletter address: kept until you unsubscribe, which deletes it.',
            'IP addresses recorded against spam: about 24 hours.'
          ]
        },
        { confirm: 'How long do you keep backup copies of the database (we suggest 90 days)? Deleted details stay in a backup until that backup is deleted.' }
      ]
    },
    {
      id: 'your-choices',
      heading: 'Seeing, correcting or deleting your information',
      blocks: [
        'You can ask us for a copy of the information we hold about you, or ask us to correct or delete it. Write to the email address at the foot of this page, from the address you used with us, or include your booking reference. The owner deals with these requests and answers within 21 days.',
        'To leave the newsletter, use the unsubscribe link in any newsletter email, or write to us.'
      ]
    },
    {
      id: 'changes',
      heading: 'Changes to this page',
      blocks: ['When what we collect or how we use it changes, we update this page and the date at the top.']
    }
  ]
});
