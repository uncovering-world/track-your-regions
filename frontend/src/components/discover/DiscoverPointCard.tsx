/**
 * Discover's panel holding one part's own card (#1271), in place of the
 * object's: `PointCard`, with the visitor's own record of the part.
 */

import { useAuth } from '../../hooks/useAuth';
import { usePinVisits, useVisitWritePending } from '../../hooks/useVisitedExperiences';
import { PointCard, type PointCardObject } from '../shared/PointCard';

export function DiscoverPointCard({ experience, pointId, onBack, onOpenPoint, onPointGone, sidesIn }: {
  experience: PointCardObject;
  pointId: number;
  onBack: () => void;
  onOpenPoint: (pointId: number, name: string) => void;
  onPointGone: () => void;
  /** The world view on screen, where a part on two of its regions asks which side (#2892). */
  sidesIn?: number;
}) {
  const { isAuthenticated } = useAuth();
  const { isPinTicked, tickPin, untickPin } = usePinVisits(experience.id);
  const visitWritePending = useVisitWritePending();
  const visited = isPinTicked(pointId);
  return (
    <PointCard
      object={experience}
      pointId={pointId}
      onBack={onBack}
      onOpenPoint={onOpenPoint}
      onPointGone={onPointGone}
      sidesIn={sidesIn}
      visited={isAuthenticated ? {
        isVisited: visited,
        onToggle: () => (visited ? untickPin(pointId) : tickPin(pointId)),
        disabled: visitWritePending,
      } : null}
    />
  );
}
