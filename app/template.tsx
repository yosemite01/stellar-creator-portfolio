// Page enter transition in CSS: the template remounts on every navigation, so
// the animation replays without shipping framer-motion to every route.
// tw-animate-css classes; motion-reduce disables it.
export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <div className="animate-in fade-in slide-in-from-bottom-2 duration-300 ease-in-out motion-reduce:animate-none">
      {children}
    </div>
  )
}
