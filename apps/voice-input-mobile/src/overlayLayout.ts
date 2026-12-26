// Use the actual viewport inside the safe area, including when the IME has
// reduced the modal independently of the application window.
export function scrollDrawerNavigation(width: number, height: number, fontScale: number) {
  return (width > height && height < 440) || (width <= 320 && height <= 600) ||
    height < 280 || fontScale >= 1.6;
}
