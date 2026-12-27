# calculator

**[calculator.scottmartin.net](https://calculator.scottmartin.net)**

A notepad that does the math. Type the way you would write it, and each line's answer appears beside it.

    rent = $2,000                    $2,000.00
    groceries $150 × 4                 $600.00
    total                            $2,600.00
    total - 15%                      $2,210.00
    5 miles in km                      8.05 km
    March 3 + 10 workdays             March 17
    7pm Denver in Madrid              3:00 am

It works on a phone, with its own keypad, and on a computer. It runs in the browser and works offline.

- **Names and totals**: `rent = $2,000`, then use `rent` below. `total`, `subtotal` and `average` read the lines above.
- **Percentages, money and loans**: tips, taxes, discounts, margins, interest and payments, with daily exchange rates.
- **Units, dates, times and time zones**: conversions, rates such as `$25/hour × 40 hours`, days between dates, workdays.
- **Linked answers**: click an answer to use it on another line. It changes when the first one does.
- **Sheets**: folders, search, export, printing and backups.

⋯ → **Reference** lists what it understands, with a search.

## Privacy

Sheets stay in your browser. There is no account and no server, and nothing you type is sent anywhere. Exchange rates are
fetched from [Frankfurter](https://frankfurter.dev); a line that asks for a past day's rate sends that date.
Clearing the site's data deletes your sheets, so keep a copy with **Settings → Back up**.

## Run it

    npm install
    npm start

`npm test` runs the tests. `npm run phone` serves it to other devices on your network.
Pushing to `main` runs the tests and deploys to GitHub Pages.

## How it works

The calculator itself is in `src/engine/`, and has no libraries: lines of text go in and answers come out. A line is rewritten into one plain form
by ordered lists of rules, then matched against a list of phrases, and otherwise read as a sum. Every rule carries an
example, and the tests check that each example still uses its rule. `src/ui/` is the page, and the text editor is
[CodeMirror](https://codemirror.net).

## Credits

Exchange rates: [Frankfurter](https://frankfurter.dev), from central banks.
Places and time zones: [city-timezones](https://www.npmjs.com/package/city-timezones), [airport-timezone](https://www.npmjs.com/package/airport-timezone)
and [countries-and-timezones](https://www.npmjs.com/package/countries-and-timezones); see [notices](public/notices.txt).

## License

[MIT](LICENSE)
