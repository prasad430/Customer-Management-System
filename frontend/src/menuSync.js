// Lets the open website tab learn at once that the admin changed a menu or the content in another
// tab. Other computers and browsers pick the change up when the website next refreshes.
function channelFor(name) {
  return {
    announce() {
      try {
        const channel = new BroadcastChannel(name)
        channel.postMessage('changed')
        channel.close()
      } catch {
        /* no BroadcastChannel here: the website's regular refresh still shows the change */
      }
    },
    listen(callback) {
      let channel
      try {
        channel = new BroadcastChannel(name)
        channel.onmessage = callback
      } catch {
        return () => {}
      }
      return () => channel.close()
    },
  }
}

const menus = channelFor('ss-home-stay-menus')
const content = channelFor('ss-home-stay-content')

export const announceMenuChange = menus.announce
export const onMenuChange = menus.listen
export const announceContentChange = content.announce
export const onContentChange = content.listen
