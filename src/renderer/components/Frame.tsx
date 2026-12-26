/** 영상의 한 장면. 볼 수 없으면 빈 칸이다 */
export const Frame = ({ url }: { url: string | null }) =>
  url ? (
    <img className="frame" src={url} alt="" loading="lazy" draggable={false} />
  ) : (
    <span className="frame" />
  );
