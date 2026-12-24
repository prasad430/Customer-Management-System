import villa from '../../assets/hero-villa.jpg'

// The hero picture: a villa and its pool at dusk (a free-to-use Pexels photograph). It is the built-in
// picture; a picture published for the home page in Content Management lies over it.
export default function SiteArt() {
  return <img className="site-hero-art" src={villa} alt="" width="1920" height="1280" decoding="async" fetchpriority="high" />
}
