import type { IdentityPanelText } from "@/components/identity/identity-panel";
import type { T } from "@/lib/i18n/app-text";

/** Courier app and Business app texts of the identity screen (Amharic in src/lib/i18n/app-am.ts). */
export function identityAppText(t: T, app: "courier" | "shop"): IdentityPanelText {
  return {
    intro: t("For everyone's safety Abiye checks who uses the app: take a selfie and add your Fayda or passport."),
    due: t("Please verify by {date}."),
    blocked: app === "courier"
      ? t("Verify your identity to work: until it is approved you cannot go on duty or take deliveries.")
      : t("Verify your identity to use Abiye Business: until it is approved the shop's orders and products are closed to you."),
    pendingTitle: t("Thank you — we are checking it"),
    pendingText: t("Usually within one working day. You can continue as soon as it is approved."),
    rejectedTitle: t("Please send it again"),
    selfieSent: t("Selfie sent — waiting for review."),
    docSent: t("ID document sent — waiting for review."),
    selfieOk: t("Selfie approved."),
    docOk: t("ID document approved."),
    selfieRejected: t("Your selfie was not accepted. Please take a new one."),
    docRejected: t("Your ID document was not accepted. Please send it again."),
    reason: t("Reason:"),
    verifiedTitle: t("Identity verified"),
    verifiedText: t("Your selfie is your profile photo."),
    form: {
      step1: t("1. Selfie"),
      selfieHelp: t("Look straight at the camera in good light, without sunglasses or a hat."),
      faceHint: t("Fit your whole face inside the green circle and hold still."), tooDark: t("The photo is too dark. Move to better light and try again."),
      tooBright: t("The photo is too bright. Move away from strong light and try again."), blurry: t("The photo is blurred. Hold the phone still and try again."),
      openCamera: t("Open camera"), takePhoto: t("Take photo"), retake: t("Take again"),
      cameraDenied: t("The camera was blocked. Allow the camera for this site in your browser settings, then try again."),
      cameraMissing: t("No camera found. Please use your phone."),
      step2: t("2. ID document"), docType: t("Document"), fayda: t("Fayda (national ID)"), passport: t("Passport"),
      docNumber: t("ID number"), docExpiry: t("Expiry date"), front: t("Photo of the front"), back: t("Photo of the back"),
      fileHelp: t("Take a photo or choose a file (JPG, PNG or PDF)."), uploadFront: t("Upload front"), uploadBack: t("Upload back"), changeFile: t("Change"),
      sendSelfie: t("Send selfie"), sendDocument: t("Send ID document"), sending: t("Sending…"),
      needSelfie: t("Take a selfie first."), needFront: t("Add a photo of your document."), needNumber: t("Enter the ID number."), needExpiry: t("Choose the expiry date of your document (after today)."),
      fileTooLarge: t("The file is too large (maximum 2 MB)."),
      privacy: t("Only Abiye's verification team sees these photos. You will not be able to open them again."),
      errors: {
        unexpected: t("Could not send. Please try again."),
        invalid_request: t("Check the ID number and the photos."),
        rate_limited: t("Too many tries. Please wait a while."),
        upload_too_large: t("The file is too large (maximum 2 MB)."),
        upload_invalid_type: t("Only JPG, PNG, WEBP or PDF files."),
        upload_rejected: t("This file was blocked by the virus scan."),
        scan_unavailable: t("The virus scan is not available right now. Please try again later."),
        scan_too_large: t("The file is too large (maximum 2 MB)."),
        upload_failed: t("Could not send. Please try again."),
        identity_pending: t("Your identity check is already waiting for review."),
        identity_verified: t("Your identity is already verified."),
        login_required: t("Please sign in again."),
      },
    },
  };
}
