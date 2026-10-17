const root = document.querySelector<HTMLDivElement>('#app');

if (root === null) {
  throw new Error('mount point #app is missing from index.html');
}

root.textContent = 'rsvp-reader';