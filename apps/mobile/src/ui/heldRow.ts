/** Whether a row is in the user's hand: lifted to be swiped away or moved. The gesture takes the touch, so the page sees no finger. */
let held = false;
export const setRowHeld = (on: boolean) => {
  held = on;
};
export const rowHeld = () => held;
