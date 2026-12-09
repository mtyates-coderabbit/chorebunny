// jsdom does not implement modal dialogs. Model the open state and initial focus
// so component tests can exercise dismissal and focus restoration.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
  this.querySelector("button")?.focus();
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
