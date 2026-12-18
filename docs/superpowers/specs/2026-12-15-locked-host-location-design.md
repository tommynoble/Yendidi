# Locked host location on the host application — design

**Status:** approved by the user on 2026-12-15. The event listing side comes later and is out of scope.

## Intent
Every host's hosting place should be saved in full and locked at the moment they apply, so the team vets one trustworthy "home base" that nobody can quietly move later. It is a safety measure for guests and hosts.

## Goals
- Save the full address (house number, street, area, city, region, postcode, country) for both "Use my current location" (GPS) and "Enter an address" (typed). Read the full address from the map pin.
- For a typed address, the map card shows the full address that was found before "Yes, that's it", so the host confirms the whole thing.
- Store on the application itself: the full address, what they typed, latitude, longitude, the method (GPS or typed), and when it was confirmed.
- Lock it: once sent, the applicant can't change these fields. Only a re-application after a "not yet" creates a new application with a new location.
- The admin page shows the full address, the coordinates, GPS or Typed, and the map link, all from the locked application.

## Non-goals
- Event listings (choosing or locking an event's location): later.
- Making the public profile's coordinates private: noted as a separate job.

## Anti-goals
- The full address must not become publicly visible. Public fields (`cook_applications.location` and `profiles.location`, which listing pages fall back to) get the general area only ("Didcot, Oxfordshire"). The full address lives in the new application column, which only the applicant and admins can read.

## Approach
The app reverse-geocodes the pin (Apple/Google on the phone, free) into a full address. New columns on `cook_applications` hold the locked location. The `protect_application_status` trigger keeps them unchanged for non-admin updates. Only one sensible approach was considered: storing the location only on the profile is what failed before, because the host can edit it and it is public.

## Details (builder's calls)
- **Full address:** line 1 is the house number plus street. For a typed address whose first part names the same street, line 1 keeps what they typed, so their house number survives an imprecise pin. Then area, city, region (if different from the city), postcode and country, with duplicates dropped.
- **Fallbacks:** if reverse geocoding fails, the typed text is used as the full address. The area falls back to the full text, as the app does today.
- **New columns:** `location_full`, `location_typed`, `location_lat`, `location_lng`, `location_confirmed_at`. `location_method` already exists.
- **Locked:** `location`, `location_full`, `location_typed`, `location_lat`, `location_lng`, `location_method` and `location_confirmed_at` can't be changed by the applicant after insert.
