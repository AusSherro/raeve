const webPush = {
  /** Ask for permission and register this device, even if it was registered
   *  before, so that it follows the person who is using it now. */
  async enable() {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (!registration?.pushManager) throw new Error('Push is not supported');
    if ((await Notification.requestPermission()) !== 'granted') {
      throw new Error('Permission denied');
    }
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      const key = await fetch('/notification/vapid-public-key');
      if (!key.ok) throw new Error('Web push is not configured');
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: this.urlBase64ToUint8Array(await key.text()),
      });
    }
    const response = await fetch('/notification/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(subscription),
    });
    if (!response.ok) throw new Error('Could not save this device');
  },
  async subscribe() {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) return;
    let subscription = await registration.pushManager.getSubscription();
    if (subscription) return;

    const keyResponse = await fetch('/notification/vapid-public-key');
    if (!keyResponse.ok) return; // web push isn't configured on this server
    const publicKey = await keyResponse.text();

    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      throw new Error('Permission denied');
    }

    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: this.urlBase64ToUint8Array(publicKey),
    });

    const response = await fetch('/notification/subscribe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      credentials: 'include', // Include cookies (access_token)
      body: JSON.stringify(subscription),
    });

    if (response.ok) console.log('Subscribed to web push');
  },
  urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding)
      .replace(/\-/g, '+')
      .replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  },
};
export default webPush;
