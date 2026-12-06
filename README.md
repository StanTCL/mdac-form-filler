# MDAC Form Filler

A Chrome extension that fills the Malaysia Digital Arrival Card form
(https://imigresen-online.imi.gov.my/mdac/register) from details you keep in a JSON file.
It **never presses Submit** and never touches the slider puzzle. You check the form and submit it yourself.

## Install (once)
1. Unzip this folder somewhere permanent, e.g. `Documents\MDACFormFiller`.
2. In Chrome, open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `MDACFormFiller` folder.
4. Pin the extension (puzzle-piece icon → pin). Clicking its icon opens the side panel.

## Use
1. Open the side panel. Fill in the first **traveller**, add one more per person, and fill in **Trip & accommodation** once.
   Together these cover all 22 fields on the MDAC form (your email fills both Email and Confirm Email).
   Or press **Open details file…** to load a saved JSON file.
2. Press **Save details file…** to keep a copy as JSON for next time.
3. Open the MDAC registration page in the current tab.
4. At the bottom of the panel, choose the traveller and press **Fill MDAC form**
   (each traveller card also has its own **Fill form with …** button). The panel lists anything it couldn't fill
   (e.g. a date the form won't accept yet, or a city that isn't in the list).
5. Check the form, drag the slider puzzle and press **Submit** on the page.
6. Tick **I've submitted this traveller's card**, reload the MDAC page for a blank form, and do the next traveller.

Your details are also kept in this browser between visits. **Clear all details from this browser…** removes them.

## Details file format
Dates can be `YYYY-MM-DD` or `DD/MM/YYYY`. Countries, states and cities use the names shown on the MDAC form
(a 3-letter code such as `SGP` works too). Leave `mobileCode` empty to use the code the page picks.

```json
{
  "format": "mdac-form-filler",
  "version": 1,
  "trip": {
    "arrivalDate": "2026-12-20",
    "departureDate": "2026-12-23",
    "travelMode": "LAND",
    "flightNo": "SJA1234B",
    "embark": "SINGAPORE",
    "accommodationType": "HOTEL/MOTEL/REST HOUSE",
    "address1": "HOTEL NAME, STREET",
    "address2": "",
    "state": "JOHOR",
    "city": "JOHOR BAHRU",
    "postcode": "80000"
  },
  "travellers": [
    {
      "name": "FULL NAME AS IN PASSPORT",
      "passportNo": "K1234567A",
      "sex": "MALE",
      "nationality": "SINGAPORE",
      "placeOfBirth": "SINGAPORE",
      "dob": "1980-01-31",
      "passportExpiry": "2031-06-30",
      "email": "you@example.com",
      "mobileCode": "65",
      "mobile": "91234567",
      "submitted": false
    }
  ]
}
```

The file contains passport numbers, so keep it somewhere private.

## Good to know
- MDAC normally accepts arrival dates only within the next 3 days. The panel warns you if your date is further away.
- If the page changes its layout, a field may show "Field not found on the page". Fill that one by hand.
- Permissions: it can only run on `imigresen-online.imi.gov.my`, and only when you press Fill.
