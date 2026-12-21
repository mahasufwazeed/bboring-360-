# Task: virtual tours in the Boring360 app

Set up the app with [SETUP.md](SETUP.md) first. Branch: `feat/virtual-tours`, from `play-swap`.

## Goal

A user joins several saved 360° scans into one tour. For example, they scan a living room, a kitchen and a bedroom, then place a "Kitchen" button on the kitchen door. Tapping it moves to the kitchen.

## Approach

Build this new, inside our Expo app, on top of the WebGL 360° viewer we already have (`panoramaViewerHtml.ts`). Don't add a second viewer or a 3D library.

Suggested data, saved on the phone:

- **Tour:** id, name, created and updated dates, rooms in order
- **Room:** id, name, the saved scan it uses, opening view, hotspots
- **Hotspot:** id, type (go to a room, or information), angles, label, target room, text

Agree the screens with Vijay, as a sketch or a Figma file, before building them.

## Stage 1: tours on the phone (do this first)

1. **Create a tour:** name it and add saved full 360° scans from the Library. Leave out partial panoramas (`isPartial`).
2. **Rooms:** rename, reorder, remove and set the opening view.
3. **Place a hotspot:** tap a point in the 360° view, then choose the room it leads to and a label. It can also be an information point with text.
4. **Edit or delete a hotspot.**
5. **View the tour:** tap a hotspot to go to that room. Show a room strip and a way back.
6. **Save on the phone:** tours survive closing and updating the app.

### How it should work

- Store each hotspot as `yawDeg` (-180 to 180) and `pitchDeg` (-90 to 90). In our viewer, 0/0 is the centre of the image, yaw grows to the right and pitch grows upwards.
- Refer to a scan by its `SavedPanoramaItem.id`. Don't copy the image.
- Send hotspots into the viewer, and taps back out, with the same messages the viewer already uses (see `badgeTap` in `panoramaViewerHtml.ts`).
- Open the 4K copy (`fileUri4k`) when there is one. 8K images in several rooms can run a phone out of memory.
- Follow `mobile/DESIGN.md` and the existing UI parts.

### Done when

- [ ] A tour with 3 rooms and 4 hotspots can be made, closed, reopened and edited.
- [ ] Hotspots stay on the same spot while turning, zooming and in tiny planet view, including at the left and right edge of the image, straight up and straight down.
- [ ] Moving through 10 rooms in a row does not crash or slow down on a normal phone.
- [ ] If a scan used in a tour is deleted, the user gets a clear message and the tour still opens.
- [ ] The normal viewer still works: website badge, 8K/4K switch, gyroscope and sharing.
- [ ] The angle maths has tests, and `npx tsc --noEmit` passes.
- [ ] The pull request has a short screen recording from a real phone.

## Stage 2: publish a tour as a link (don't start yet)

Stage 1 must work fully without a server. Vijay will decide these before stage 2:

- Which server stores published tours and their images, and what it costs.
- How long a link works, and how the user stops sharing it.
- What the web page for a tour looks like.

Whatever is chosen, only the owner may change or publish a tour, the images must be uploaded before the link is shown, and a failed upload must never look like a success.

## Not part of this task

Floor plans, measurements, payments, analytics, iOS, and any change to scanning or stitching.
