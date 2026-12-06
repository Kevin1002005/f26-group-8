// Preview uses the same dialog students see in Opportunities. Its preview
// mode leaves the application and tracker controls out.
import { useEffect, useRef } from 'react';
import { OpportunityDialog, toOpportunity } from '../Discovery.jsx';

export default function ListingPreview({ job, company, onClose, actions }) {
    const dialog = useRef(null);
    useEffect(() => {
        const element = dialog.current;
        const launcher = document.activeElement;
        if (!element) return;
        const close = () => {
            onClose();
            if (launcher instanceof HTMLElement) launcher.focus();
        };
        element.addEventListener('close', close);
        // React may run this setup twice in development. Removing the listener is enough:
        // when the preview unmounts, the browser removes the dialog itself from the top layer.
        if (!element.open) element.showModal();
        return () => element.removeEventListener('close', close);
    }, [onClose]);

    const opportunity = toOpportunity({
        ...job,
        id: job.id ?? 'new-listing',
        title: job.title || 'Untitled opportunity',
        organization: job.organization || company || 'Your organization',
        source: 'employer',
    });

    return (
        <OpportunityDialog
            opportunity={opportunity}
            ref={dialog}
            idPrefix="employer-preview-"
            isGuest
            readOnly
            preview
            previewActions={actions}
        />
    );
}
