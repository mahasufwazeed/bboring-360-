# Boring360: privacy policy changes and Play Data safety answers

**DRAFT, 19 December 2026. Not published.** For Jeeva sir to approve and a lawyer to check.
The policy is at https://api.boring360.com/privacy (last updated 7 December 2026).

This draft describes app version 1.1.0 (14) running on the company server. Publish it when that version is released, not before.

## Settle before publishing

1. **Finished panoramas on the scan server.** Nothing deletes them today, and they are not linked to an account, so deleting an account does not remove them. The wording below says 7 days. Automatic deletion is written and tested on a PC, but not switched on yet. **Jeeva sir to confirm the 7 days.**
2. **Photos of unfinished scans.** The 24-hour wording is true once the new clean-up is running on the company server. The code is written and tested on a PC, but not switched on yet.
3. **Where Modal processes scans.** The server's address is in the US, but we have not fixed the processing region. Confirm the wording with Modal's terms.
4. **AWS in Sydney.** Arwind to confirm this is still right for community posts and accounts.
5. **Modal's data terms.** The company should accept Modal's data processing agreement. The "Shared: No" answers below depend on Modal acting only for us.

## Part 1: Policy changes

### 2.1 Account information: add email sign-in

> You can create an account with Google Sign-In or with an email address and password. Both are handled by Google's Firebase Authentication. If you use an email address and password, Firebase stores your password in protected form and sends you emails to confirm your address or reset your password. Boring360 does not see or store your password.

### 2.2 Photos: add face and number plate blurring

> When your panorama is made, our server automatically looks for faces and vehicle number plates and blurs the ones it finds. We do this only to blur them. We do not identify anyone, and we do not create or keep face profiles. Automatic blurring can miss some faces and plates, such as small, turned or partly hidden ones, so please check your panorama before you share it.

### On-device and server processing: replace

**The current policy is wrong here.** It says captures stay on the phone until the user starts stitching. The app uploads each photo during a guided scan.

> During a guided scan, each photo is sent to our processing server over an encrypted connection as soon as it is taken, together with the direction the phone was facing and the camera's focal length. This makes your result ready sooner. If you choose photos from your gallery, they are sent when you start stitching.
>
> Your original photos are deleted from the server when stitching ends, whether or not it succeeds. If you leave a scan unfinished, or processing is interrupted, its photos are deleted within 24 hours.
>
> The finished panorama is kept on the processing server for up to 7 days so that the app can download it, and is then deleted. Your own copy stays on your phone until you delete it.

### Community: add automatic posting and private profiles

> You choose who sees your new panoramas. The setting is "Only me" unless you change it. If you choose "Everyone", each new finished panorama is posted to the community automatically, with its title, your display name and your profile photo, where available. You can change this setting or delete a post at any time.
>
> If you set your profile to private, other people cannot see your posts.

### Share links: add

> If you create a share link, a copy of that panorama is stored on our server and anyone with the link can open it. Links stop working after 30 days, or sooner if you stop sharing.

### Third parties: add Modal and correct AWS

> **Modal Labs, Inc. (Modal)** provides the cloud servers that turn your photos into panoramas and host share links. Processing may take place in the United States and other countries where Modal operates.
>
> **Amazon Web Services (AWS)** hosts community accounts, posts, comments and published panoramas, in Sydney, Australia.

Also remove "image processing" from what AWS does, and change the sentence that says the main processing takes place in Sydney.

### Notifications: add

> The app can show a notification when your panorama is ready. Google's Firebase software in the app may create an identifier for this installation of the app.

### Retention: replace these lines

| Data | Kept for |
|---|---|
| Uploaded photos | Until stitching ends; within 24 hours if the scan is unfinished or interrupted |
| Finished panoramas on the scan server | Up to 7 days |
| Share links | 30 days, or until you stop sharing |
| Community posts | Until you delete the post or your account |

Keep the rest of the policy as it is, and update both dates at the top.

## Part 2: Play Console, Data safety form

| Question | Answer |
|---|---|
| Does the app collect or share any of the listed data? | **Yes** |
| Is all data encrypted in transit? | **Yes** |
| Can users ask for their data to be deleted? | **Yes**: https://api.boring360.com/delete-account (also in the app) |

### Data to declare

For every row: **Collected: Yes. Shared: No. Processed only temporarily ("ephemerally"): No.**

| Data type | Required or optional | Purpose |
|---|---|---|
| Name | Required | App functionality, Account management |
| Email address | Required | App functionality, Account management |
| User IDs | Required | App functionality, Account management, Fraud prevention and security |
| Photos | Required | App functionality |
| Other user-generated content (titles, descriptions, comments, upgrade messages) | Optional | App functionality |
| Other actions (likes) | Optional | App functionality |
| Device or other IDs (Firebase installation ID) | Required | App functionality |

### Why "Shared" is No

- Google, AWS and Modal handle the data for us, which Google Play does not count as sharing.
- Community posts and share links are made public by the user's own choice.

### Do not declare

- **Location:** the app does not ask for it, and from version 14 it removes location data from every scan photo before upload.
- **Audio, contacts, calendar, financial or health data:** not used.
- **Crash logs and analytics:** the app has no crash-reporting or analytics tool.
- **Diagnostics:** the app sends none, but the servers keep request logs. Arwind to confirm the community server does not collect any from the app.

## How this was checked

The draft is based on the app and scan server code, the live policy page and Google Play's Data safety help page, read on 19 December 2026. The community server's own storage, logs and backups were not checked. The form's wording may differ slightly in Play Console.
