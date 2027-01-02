// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors. Portions derived from matter.js, Copyright 2022-2026 Matter.js Authors, Apache-2.0. Portions derived from matterjs-server, Copyright 2025-2026 Open Home Foundation, Apache-2.0.

package gofabric

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"net/netip"
	"slices"
	"sync"
	"time"

	"thingfabric.dev/go-fabric/cluster/spec"
	"thingfabric.dev/go-fabric/cluster/spec/accesscontrol"
	"thingfabric.dev/go-fabric/cluster/spec/basicinformation"
	"thingfabric.dev/go-fabric/cluster/spec/binding"
	"thingfabric.dev/go-fabric/cluster/spec/bridgeddevicebasicinformation"
	"thingfabric.dev/go-fabric/cluster/spec/icdmanagement"
	"thingfabric.dev/go-fabric/cluster/spec/operationalcredentials"
	"thingfabric.dev/go-fabric/controller/client"
	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/schema"

	"thingfabric.dev/go-fabric-ui/fabricui"
)

// The Matter 1.6.1 ids of the attributes the inventory reads from the
// image: Descriptor (0x001D) DeviceTypeList (0x0000), ServerList
// (0x0001), ClientList (0x0002) and TagList (0x0004); FixedLabel (0x0040) and UserLabel
// (0x0041) LabelList (0x0000) — the ids of go-fabric's generated
// cluster/spec packages, which the import rule (internal/arch) keeps this
// adapter from importing beyond the ones it encodes or reads by name with.
const (
	clusterDescriptor  datatype.ClusterID   = 0x001D
	attrDeviceTypeList datatype.AttributeID = 0x0000
	attrServerList     datatype.AttributeID = 0x0001
	attrClientList     datatype.AttributeID = 0x0002
	attrTagList        datatype.AttributeID = 0x0004
	clusterFixedLabel  datatype.ClusterID   = 0x0040
	clusterUserLabel   datatype.ClusterID   = 0x0041
	attrLabelList      datatype.AttributeID = 0x0000
)

// node is a commissioned client.Node as a fabricui.ControllerNode.
type node struct {
	s  *source
	n  *client.Node
	id datatype.NodeID
}

func (w *node) ID() datatype.NodeID { return w.id }

func (w *node) Record() fabricui.NodeRecord { return nodeRecord(w.n.Record()) }

// nodeRecord is the port's record of go-fabric's.
func nodeRecord(r client.Record) fabricui.NodeRecord {
	out := fabricui.NodeRecord{
		FabricIndexOnPeer: r.FabricIndexOnPeer, Hostname: r.Hostname, OperationalHost: r.OperationalHost,
		DiscoveredAt: r.DiscoveredAt, CommissionedAt: r.CommissionedAt,
		Discriminator: r.Discriminator, VendorID: r.VendorID, ProductID: r.ProductID, DeviceType: r.DeviceType,
		DeviceName: r.DeviceName, Addresses: []string{},
	}
	if r.PeerAddress != nil {
		out.FabricIndex = r.PeerAddress.FabricIndex
	}
	for _, a := range r.Addresses {
		out.Addresses = append(out.Addresses, netip.AddrPortFrom(a.IP, a.Port).String())
	}
	return out
}

func (w *node) Properties() fabricui.NodeProperties {
	p := w.n.Properties()
	out := fabricui.NodeProperties{
		SupportsThread: p.SupportsThread, SupportsWiFi: p.SupportsWifi, SupportsEthernet: p.SupportsEthernet,
		MainsPowered: p.MainsPowered, BatteryPowered: p.BatteryPowered,
		IntermittentlyConnected: p.IntermittentlyConnected, LongIdleTimeOperating: p.LongIdleTimeOperating,
		ThreadSleepyEndDevice: p.ThreadSleepyEndDevice, DeviceTypes: slices.Clone(p.DeviceTypes),
	}
	if p.IdleModeDuration != nil {
		out.IdleModeDuration = *p.IdleModeDuration
	}
	if p.SpecificationVersion != nil {
		out.SpecificationVersion = *p.SpecificationVersion
	}
	return out
}

// imageValue decodes an attribute of the image's root endpoint into v through its
// definition; false when the image lacks it or it does not fit.
func (w *node) imageValue(cluster datatype.ClusterID, attr datatype.AttributeID, v any) bool {
	e := w.n.Endpoint(0)
	if e == nil {
		return false
	}
	return endpointValue(w.n.Version(), e, cluster, attr, v)
}

// endpointValue decodes an attribute of an endpoint of the image into v,
// rendered by name as Read renders it, in version, the node's; false when
// the image lacks it or it does not fit.
func endpointValue(version *schema.VersionProfile, e *client.Endpoint, cluster datatype.ClusterID, attr datatype.AttributeID, v any) bool {
	c := e.Cluster(cluster)
	if c == nil {
		return false
	}
	val, ok := c.Value(attr)
	if !ok {
		return false
	}
	raw, err := client.DecodeJSON(client.AttributeField(version, cluster, attr), val, client.NameBased)
	if err != nil {
		return false
	}
	return json.Unmarshal(raw, v) == nil
}

// Basic reads BasicInformation from the image, no interaction.
func (w *node) Basic() fabricui.NodeBasic {
	var b fabricui.NodeBasic
	const bi = basicinformation.ClusterID
	w.imageValue(bi, basicinformation.AttrVendorId, &b.VendorID)
	w.imageValue(bi, basicinformation.AttrVendorName, &b.VendorName)
	w.imageValue(bi, basicinformation.AttrProductId, &b.ProductID)
	w.imageValue(bi, basicinformation.AttrProductName, &b.ProductName)
	w.imageValue(bi, basicinformation.AttrNodeLabel, &b.NodeLabel)
	w.imageValue(bi, basicinformation.AttrSerialNumber, &b.SerialNumber)
	w.imageValue(bi, basicinformation.AttrSoftwareVersionString, &b.SoftwareVersion)
	return b
}

func (w *node) ConnectionState() fabricui.ConnectionState { return connectionOf(w.n.ConnectionState()) }

func (w *node) SubscriptionActive() bool { return w.n.SubscriptionActive() }
func (w *node) Disabled() bool           { return w.n.Disabled() }

// Asleep is a node whose next request go-fabric would hold
// (client.DeliverHeld, controller/client/delivery.go:20-22 at v0.52.0) while
// its check-ins arrive as agreed.
func (w *node) Asleep() (nextCheckIn time.Time, asleep bool) {
	d := w.n.Delivery(context.Background())
	if c := w.n.ICD(); d.Kind != client.DeliverHeld || c == nil || !c.Available() {
		return time.Time{}, false
	}
	return d.CheckIn, true
}

// AwaitAwake waits with client.Node.AwaitAwake, which sends nothing
// (controller/client/interact.go:115-121 at v0.52.0). That ends without an
// error too when the registration ends, the node is removed or the device turns
// into one that does not sleep: whoever waits goes on
// (icd/peer_wakefulness.go:286-289, 346-354 and 374-383). Of these only the
// last can hear a request, so the node is looked at again.
func (w *node) AwaitAwake(ctx context.Context, wait time.Duration) error {
	d := w.n.Delivery(ctx)
	if d.Kind != client.DeliverHeld {
		return nil
	}
	if wait <= 0 {
		return &fabricui.NodeAsleepError{Node: w.id, NextCheckIn: d.CheckIn}
	}
	if err := w.n.AwaitAwake(client.WithICDAwaitTimeout(ctx, wait)); err != nil {
		return w.error(ctx, err)
	}
	if d := w.n.Delivery(ctx); d.Kind == client.DeliverHeld {
		// It woke and fell asleep again.
		return &fabricui.NodeAsleepError{Node: w.id, NextCheckIn: d.CheckIn}
	}
	// The last look: the wakefulness goes with the registration.
	if c := w.n.ICD(); c == nil || c.Wakefulness() == nil || !w.n.IsCommissioned() {
		return fabricui.ErrNodeNotAwaited
	}
	return nil
}

// dozeWait is what is left of a request's wait once AwaitAwake returned: a
// node that fell asleep again between two requests of one route is refused,
// not waited for.
const dozeWait = time.Second

// unheld keeps go-fabric from holding a request until the node's next
// check-in, which a read, a write and an invoke do on their own
// (controller/client/icd.go:285-314 at v0.52.0).
func unheld(ctx context.Context) context.Context { return client.WithICDAwaitTimeout(ctx, dozeWait) }

// error is [nodeError], a node that slept on with its next check-in.
func (w *node) error(ctx context.Context, err error) error {
	if _, ok := errors.AsType[*client.ICDPeerAsleepError](err); ok {
		return &fabricui.NodeAsleepError{Node: w.id, NextCheckIn: w.n.Delivery(ctx).CheckIn}
	}
	return nodeError(err)
}

// DecommissionUnfinished is client.Node.DecommissionUnfinished.
func (w *node) DecommissionUnfinished() bool { return w.n.DecommissionUnfinished() }

func (w *node) Endpoints() []fabricui.NodeEndpoint {
	version, eps := w.n.Version(), w.n.Endpoints()
	out := make([]fabricui.NodeEndpoint, 0, len(eps))
	for _, ep := range eps {
		e := fabricui.NodeEndpoint{Number: ep.Number(), Name: ep.Name(), Parent: parentOf(ep), DeviceTypes: deviceTypes(version, ep), Clusters: []fabricui.NodeCluster{}, ClientClusters: clientClusters(version, ep)}
		var reachable bool
		if endpointValue(version, ep, bridgeddevicebasicinformation.ClusterID, bridgeddevicebasicinformation.AttrReachable, &reachable) {
			e.Reachable = &reachable
		}
		e.Bridged = bridgedOf(version, ep)
		for _, c := range ep.Clusters() {
			e.Clusters = append(e.Clusters, fabricui.NodeCluster{ID: c.ID(), Name: c.Name(), Revision: c.Revision(), Features: append([]string{}, c.Features()...)})
		}
		out = append(out, e)
	}
	return out
}

// bridgedOf is the endpoint's BridgedDeviceBasicInformation SerialNumber,
// NodeLabel, ProductName and UniqueID as the image holds them; empty for
// an endpoint that does not serve the cluster.
func bridgedOf(version *schema.VersionProfile, ep *client.Endpoint) fabricui.BridgedIdentity {
	var b fabricui.BridgedIdentity
	const bb = bridgeddevicebasicinformation.ClusterID
	endpointValue(version, ep, bb, bridgeddevicebasicinformation.AttrSerialNumber, &b.SerialNumber)
	endpointValue(version, ep, bb, bridgeddevicebasicinformation.AttrNodeLabel, &b.NodeLabel)
	endpointValue(version, ep, bb, bridgeddevicebasicinformation.AttrProductName, &b.ProductName)
	endpointValue(version, ep, bb, bridgeddevicebasicinformation.AttrUniqueId, &b.UniqueID)
	return b
}

// parentOf is the endpoint whose parts list names ep; nil for the root
// and a top-level endpoint.
func parentOf(ep *client.Endpoint) *datatype.EndpointNumber {
	if o := ep.Owner(); o != nil && o.Number() != 0 {
		p := o.Number()
		return &p
	}
	return nil
}

// deviceTypes is the endpoint's Descriptor DeviceTypeList in its order,
// each with the schema's name; the endpoint's device type alone while the
// image holds no list.
func deviceTypes(version *schema.VersionProfile, ep *client.Endpoint) []fabricui.NodeDeviceType {
	var list []struct {
		DeviceType datatype.DeviceTypeID `json:"deviceType"`
		Revision   uint16                `json:"revision"`
	}
	out := []fabricui.NodeDeviceType{}
	if endpointValue(version, ep, clusterDescriptor, attrDeviceTypeList, &list) && len(list) > 0 {
		for _, dt := range list {
			out = append(out, fabricui.NodeDeviceType{ID: dt.DeviceType, Name: deviceTypeName(version, dt.DeviceType), Revision: dt.Revision})
		}
		return out
	}
	if dt := ep.DeviceType(); dt != 0 {
		t := fabricui.NodeDeviceType{ID: dt}
		if d := ep.Device(); d != nil {
			t.Name = d.Name
		}
		if rev, ok := ep.DeviceRevision(); ok {
			t.Revision = rev
		}
		out = append(out, t)
	}
	return out
}

// deviceTypeName is a device type's name in the node's version; empty for a
// manufacturer-specific or unknown one.
func deviceTypeName(version *schema.VersionProfile, id datatype.DeviceTypeID) string {
	name, _ := version.DeviceTypeName(id)
	return name
}

// clusterName is a cluster's name: its definition's, else the node's version's;
// empty for one neither names.
func clusterName(version *schema.VersionProfile, id datatype.ClusterID, def *spec.Cluster) string {
	if def != nil {
		return def.Name
	}
	name, _ := version.ClusterName(id)
	return name
}

// globalAttributeNames are the global attributes' names (Matter Core 7.13),
// which no generated definition lists.
var globalAttributeNames = map[datatype.AttributeID]string{
	spec.AttrGeneratedCommandList: "GeneratedCommandList",
	spec.AttrAcceptedCommandList:  "AcceptedCommandList",
	spec.AttrEventList:            "EventList",
	spec.AttrAttributeList:        "AttributeList",
	spec.AttrFeatureMap:           "FeatureMap",
	spec.AttrClusterRevision:      "ClusterRevision",
}

// EndpointDetail is one endpoint of the image with its inventory, read from
// the controller's cache only: the Descriptor's DeviceTypeList and TagList,
// FixedLabel and UserLabel, BridgedDeviceBasicInformation Reachable and
// identity, the parts on the image's tree, the device type conformance
// (client.Endpoint.Conformance) and every ready cluster without its values.
func (w *node) EndpointDetail(number datatype.EndpointNumber) (fabricui.EndpointDetail, error) {
	ep := w.n.Endpoint(number)
	if ep == nil {
		return fabricui.EndpointDetail{}, fmt.Errorf("%w: %d", fabricui.ErrEndpointNotFound, number)
	}
	version := w.n.Version()
	d := fabricui.EndpointDetail{
		Number: number, Parent: parentOf(ep), Name: ep.Name(), Reachable: true, DeviceTypes: deviceTypes(version, ep),
		Tags: tagsOf(version, ep), Labels: labelsOf(version, ep), Parts: []datatype.EndpointNumber{}, Clusters: []fabricui.ClusterDetail{},
	}
	endpointValue(version, ep, bridgeddevicebasicinformation.ClusterID, bridgeddevicebasicinformation.AttrReachable, &d.Reachable)
	d.Bridged = bridgedOf(version, ep)
	for _, p := range ep.Parts() {
		d.Parts = append(d.Parts, p.Number())
	}
	for _, c := range ep.Clusters() {
		d.Clusters = append(d.Clusters, clusterDetail(version, c, false))
	}
	d.Conformance = conformanceOf(version, ep.Conformance())
	return d, nil
}

// ClusterDetail is one ready cluster of an endpoint of the image with the
// values the controller holds, rendered by name as Read renders them.
func (w *node) ClusterDetail(number datatype.EndpointNumber, cluster datatype.ClusterID) (fabricui.ClusterDetail, error) {
	ep := w.n.Endpoint(number)
	if ep == nil {
		return fabricui.ClusterDetail{}, fmt.Errorf("%w: %d", fabricui.ErrEndpointNotFound, number)
	}
	version := w.n.Version()
	c := ep.Cluster(cluster)
	if c == nil {
		// Until the Descriptor is read the image cannot tell a cluster
		// the endpoint lacks from one not read yet.
		if ep.Cluster(clusterDescriptor) == nil {
			return fabricui.ClusterDetail{}, fmt.Errorf("%w: the Descriptor of endpoint %d", fabricui.ErrNotRead, number)
		}
		var servers []datatype.ClusterID
		if endpointValue(version, ep, clusterDescriptor, attrServerList, &servers) && slices.Contains(servers, cluster) {
			return fabricui.ClusterDetail{}, fmt.Errorf("%w: cluster 0x%04X on endpoint %d", fabricui.ErrNotRead, cluster, number)
		}
		return fabricui.ClusterDetail{}, fmt.Errorf("%w: 0x%04X on endpoint %d", fabricui.ErrClusterNotFound, cluster, number)
	}
	return clusterDetail(version, c, true), nil
}

// tagsOf is the endpoint's Descriptor TagList; empty without one.
func tagsOf(version *schema.VersionProfile, ep *client.Endpoint) []fabricui.SemanticTag {
	var list []struct {
		MfgCode     *datatype.VendorID `json:"mfgCode"`
		NamespaceID uint8              `json:"namespaceId"`
		Tag         uint8              `json:"tag"`
		Label       *string            `json:"label"`
	}
	endpointValue(version, ep, clusterDescriptor, attrTagList, &list)
	out := make([]fabricui.SemanticTag, 0, len(list))
	for _, t := range list {
		st := fabricui.SemanticTag{MfgCode: t.MfgCode, Namespace: t.NamespaceID, Tag: t.Tag}
		if t.Label != nil {
			st.Label = *t.Label
		}
		out = append(out, st)
	}
	return out
}

// labelsOf is the endpoint's FixedLabel LabelList, then its UserLabel
// LabelList.
func labelsOf(version *schema.VersionProfile, ep *client.Endpoint) []fabricui.EndpointLabel {
	return append(labelList(version, ep, clusterFixedLabel, false), labelList(version, ep, clusterUserLabel, true)...)
}

// labelList is the LabelList of a FixedLabel or UserLabel cluster.
func labelList(version *schema.VersionProfile, ep *client.Endpoint, cluster datatype.ClusterID, user bool) []fabricui.EndpointLabel {
	var list []struct {
		Label string `json:"label"`
		Value string `json:"value"`
	}
	endpointValue(version, ep, cluster, attrLabelList, &list)
	out := make([]fabricui.EndpointLabel, 0, len(list))
	for _, l := range list {
		out = append(out, fabricui.EndpointLabel{Label: l.Label, Value: l.Value, User: user})
	}
	return out
}

// conformanceOf is the port's form of client.ConformanceReport; its
// informational client findings stay out.
func conformanceOf(version *schema.VersionProfile, r client.ConformanceReport) *fabricui.Conformance {
	out := &fabricui.Conformance{Status: r.Status.String(), Violations: []fabricui.ConformanceViolation{}, Unjudged: []fabricui.ClusterElement{}}
	for i := range r.Violations {
		v := &r.Violations[i]
		out.Violations = append(out.Violations, fabricui.ConformanceViolation{
			DeviceType: v.DeviceType, DeviceTypeID: v.DeviceTypeID, Requirement: v.Requirement, Kind: string(v.Kind), Detail: v.Detail,
		})
	}
	for _, id := range r.Unjudged {
		out.Unjudged = append(out.Unjudged, fabricui.ClusterElement{ID: uint32(id), Name: clusterName(version, id, nil)})
	}
	return out
}

// clusterDetail is a ready cluster's inventory from the image: revision,
// FeatureMap with its features (the codes of client.Cluster.Features, the
// bit from the schema, the title from the definition), DataVersion,
// AttributeList — with the values when values is set — the command lists
// and the EventList where the peer reports one, each named by the
// definition where it has one.
func clusterDetail(version *schema.VersionProfile, c *client.Cluster, values bool) fabricui.ClusterDetail {
	def := c.Definition()
	d := fabricui.ClusterDetail{
		ID: c.ID(), Name: clusterName(version, c.ID(), def), Revision: c.Revision(), FeatureMap: c.FeatureMap(),
		Features: []fabricui.ClusterFeature{}, Attributes: []fabricui.ClusterAttribute{},
		Accepted: commands(version, c.ID(), c.AcceptedCommands(), spec.Request), Generated: commands(version, c.ID(), c.GeneratedCommands(), spec.Response),
		Events: []fabricui.ClusterElement{},
	}
	if v, ok := c.Version(); ok {
		d.DataVersion = &v
	}
	known := version.ClusterFeatures(c.ID())
	for _, code := range c.Features() {
		f := fabricui.ClusterFeature{Code: code}
		if i := slices.IndexFunc(known, func(k schema.ClusterFeature) bool { return k.Name == code }); i >= 0 {
			f.Bit = known[i].Bit
		}
		if def != nil {
			if df := def.Feature(code); df != nil {
				f.Title = df.Title
			}
		}
		d.Features = append(d.Features, f)
	}
	for _, id := range c.AttributeList() {
		a := fabricui.ClusterAttribute{ID: id, Name: globalAttributeNames[id]}
		if da := modelAttribute(version, c.ID(), id); da != nil {
			a.Name = da.Name
			a.Secret = spec.ContainsSecret(spec.AttributeField(da))
		}
		if values {
			if v, ok := c.Value(id); ok {
				// A value that does not render is left out, not null.
				if raw, err := client.DecodeJSON(client.AttributeField(version, c.ID(), id), v, client.NameBased); err == nil {
					a.Value = raw
				}
			}
		}
		d.Attributes = append(d.Attributes, a)
	}
	var events []datatype.EventID
	if v, ok := c.Value(spec.AttrEventList); ok {
		if raw, err := client.DecodeJSON(client.AttributeField(version, c.ID(), spec.AttrEventList), v, client.NameBased); err == nil {
			_ = json.Unmarshal(raw, &events)
		}
	}
	for _, id := range events {
		e := fabricui.ClusterElement{ID: uint32(id)}
		if def != nil {
			if de := def.Event(id); de != nil {
				e.Name = de.Name
			}
		}
		d.Events = append(d.Events, e)
	}
	return d
}

// commands names a command list by the commands of the direction the
// definition and its extensions have.
func commands(version *schema.VersionProfile, cluster datatype.ClusterID, ids []datatype.CommandID, dir spec.Direction) []fabricui.ClusterElement {
	out := make([]fabricui.ClusterElement, 0, len(ids))
	for _, id := range ids {
		e := fabricui.ClusterElement{ID: uint32(id)}
		if dc := modelCommand(version, cluster, id, dir); dc != nil {
			e.Name = dc.Name
		}
		out = append(out, e)
	}
	return out
}

// Events are the events the controller received from the node, from its
// event history (client.Node.EventHistory, go-fabric
// controller/client/event_history.go:100-115 at 894adbcd), each named by
// the node's version (client.Node.Version) and its data rendered by name as Read
// renders a value (client.DecodeJSON with client.EventField); data that
// does not render is left out.
func (w *node) Events(since datatype.EventNumber, limit int) []fabricui.EventRecord {
	version, hist := w.n.Version(), w.n.EventHistory(since, limit)
	out := make([]fabricui.EventRecord, 0, len(hist))
	for i := range hist {
		e := &hist[i]
		p := e.Path
		r := fabricui.EventRecord{
			Number: e.Number, Priority: fabricui.EventPriorityName(uint8(e.Priority)),
			Endpoint: p.Endpoint, Cluster: p.Cluster, Event: p.Event,
		}
		r.Name, _ = version.EventName(p.Cluster, p.Event)
		r.EpochMS = epochMS(e.EpochTimestamp)
		if e.HasValue {
			if raw, err := client.DecodeJSON(client.EventField(version, p.Cluster, p.Event), e.Value, client.NameBased); err == nil {
				r.Data = raw
			}
		}
		out = append(out, r)
	}
	return out
}

// Read reads concrete paths without data version filters, fabric-filtered
// or not — go-fabric-server's read_attribute (controllerapi/cmd_interact.go:68-110
// at v0.3.2) — and renders each value by name.
func (w *node) Read(ctx context.Context, paths []fabricui.AttributePath, fabricFiltered bool) ([]fabricui.AttributeValue, error) {
	req := client.ReadRequest{IncludeKnownVersions: true}
	for _, p := range paths {
		req.Attributes = append(req.Attributes, client.AttributeAt(p.Endpoint, p.Cluster, p.Attribute))
	}
	req.NoFabricFilter = !fabricFiltered
	rep, err := w.n.Read(unheld(ctx), req)
	if err != nil {
		return nil, w.error(ctx, err)
	}
	version := w.n.Version()
	got := map[fabricui.AttributePath]fabricui.AttributeValue{}
	for i := range rep.Attributes {
		d := &rep.Attributes[i]
		p := fabricui.AttributePath{Endpoint: d.Path.Endpoint, Cluster: d.Path.Cluster, Attribute: d.Path.Attribute}
		raw, err := client.DecodeJSON(client.AttributeField(version, p.Cluster, p.Attribute), d.Value, client.NameBased)
		if err != nil {
			raw = json.RawMessage("null")
		}
		got[p] = fabricui.AttributeValue{Path: p, Value: raw, DataVersion: d.DataVersion}
	}
	for _, st := range rep.Statuses {
		p := fabricui.AttributePath{Endpoint: st.Path.Endpoint, Cluster: st.Path.Cluster, Attribute: st.Path.Attribute}
		got[p] = fabricui.AttributeValue{Path: p, Status: uint8(st.Status)}
	}
	out := make([]fabricui.AttributeValue, 0, len(paths))
	for _, p := range paths {
		if v, ok := got[p]; ok {
			out = append(out, v)
		}
	}
	return out, nil
}

// fabricIndex is our fabric's index on the node: the record's, else the
// node's CurrentFabricIndex — the index a fabric-scoped entry carries.
func (w *node) fabricIndex(ctx context.Context) (datatype.FabricIndex, error) {
	if idx := w.n.Record().FabricIndexOnPeer; idx != 0 {
		return idx, nil
	}
	path := fabricui.AttributePath{Endpoint: 0, Cluster: operationalcredentials.ClusterID, Attribute: operationalcredentials.AttrCurrentFabricIndex}
	values, err := w.Read(ctx, []fabricui.AttributePath{path}, true)
	if err != nil {
		return 0, err
	}
	for _, v := range values {
		var idx datatype.FabricIndex
		if v.Status == 0 && json.Unmarshal(v.Value, &idx) == nil && idx != 0 {
			return idx, nil
		}
	}
	return 0, fmt.Errorf("%w: the node reports no CurrentFabricIndex", fabricui.ErrNodeFailed)
}

// aclList builds the AccessControl ACL from the generated definition's
// AccessControlEntryStruct, our fabric's index in every entry.
func aclList(entries []fabricui.ACLEntry, idx datatype.FabricIndex) spec.List[accesscontrol.AccessControlEntryStruct] {
	out := make(spec.List[accesscontrol.AccessControlEntryStruct], 0, len(entries))
	for _, e := range entries {
		s := accesscontrol.AccessControlEntryStruct{
			Privilege:   accesscontrol.AccessControlEntryPrivilegeEnum(e.Privilege),
			AuthMode:    accesscontrol.AccessControlEntryAuthModeEnum(e.AuthMode),
			FabricIndex: idx,
		}
		s.Subjects, s.Targets = spec.NullOf[[]uint64](), spec.NullOf[[]accesscontrol.AccessControlTargetStruct]()
		if len(e.Subjects) > 0 {
			s.Subjects = spec.Nullable[[]uint64]{Value: append([]uint64{}, e.Subjects...)}
		}
		if len(e.Targets) > 0 {
			ts := make([]accesscontrol.AccessControlTargetStruct, 0, len(e.Targets))
			for _, t := range e.Targets {
				ts = append(ts, accesscontrol.AccessControlTargetStruct{
					Cluster: nullable(t.Cluster), Endpoint: nullable(t.Endpoint), DeviceType: nullable(t.DeviceType),
				})
			}
			s.Targets = spec.Nullable[[]accesscontrol.AccessControlTargetStruct]{Value: ts}
		}
		out = append(out, s)
	}
	return out
}

// nullable is v as a nullable member: nil is null, the wildcard.
func nullable[T any](v *T) spec.Nullable[T] {
	if v == nil {
		return spec.NullOf[T]()
	}
	return spec.Nullable[T]{Value: *v}
}

// bindingList builds the Binding list from the generated definition's
// TargetStruct.
func bindingList(targets []fabricui.BindingTarget, idx datatype.FabricIndex) spec.List[binding.TargetStruct] {
	out := make(spec.List[binding.TargetStruct], 0, len(targets))
	for _, t := range targets {
		out = append(out, binding.TargetStruct{Node: t.Node, Group: t.Group, Endpoint: t.Endpoint, Cluster: t.Cluster, FabricIndex: idx})
	}
	return out
}

// Write writes one attribute in one write — go-fabric-server's
// write_attribute and, for the typed lists, set_acl_entry and
// set_node_binding (controllerapi/cmd_interact.go:285-340,
// cmd_acl.go:37-62 at v0.3.2): a JSON value by the attribute's definition
// (client.EncodeJSON), an ACL or a Binding list from the generated
// structs. The node's status for the path is the answer, not an error. With
// a DataVersion a list goes as a whole or not at all: its elements follow
// only once the node took the REPLACE-ALL at that version (go-fabric
// client/interaction/write_chunk.go:272-280 at v0.51.0).
func (w *node) Write(ctx context.Context, p fabricui.AttributePath, value any, o fabricui.WriteOptions) (fabricui.WriteStatus, error) {
	var enc client.Encodable
	switch v := value.(type) {
	case json.RawMessage:
		e, err := client.EncodeJSON(client.AttributeField(w.n.Version(), p.Cluster, p.Attribute), v)
		if err != nil {
			return fabricui.WriteStatus{}, w.error(ctx, err)
		}
		enc = e
	case []fabricui.ACLEntry:
		if p.Cluster != accesscontrol.ClusterID || p.Attribute != accesscontrol.AttrAcl {
			return fabricui.WriteStatus{}, fmt.Errorf("%w: ACL entries go to AccessControl ACL", fabricui.ErrInvalidArgument)
		}
		idx, err := w.fabricIndex(ctx)
		if err != nil {
			return fabricui.WriteStatus{}, err
		}
		enc = aclList(v, idx)
	case []fabricui.BindingTarget:
		if p.Cluster != binding.ClusterID || p.Attribute != binding.AttrBinding {
			return fabricui.WriteStatus{}, fmt.Errorf("%w: binding targets go to Binding", fabricui.ErrInvalidArgument)
		}
		idx, err := w.fabricIndex(ctx)
		if err != nil {
			return fabricui.WriteStatus{}, err
		}
		enc = bindingList(v, idx)
	default:
		return fabricui.WriteStatus{}, fmt.Errorf("%w: a value of type %T", fabricui.ErrInvalidArgument, value)
	}
	opts := client.WriteOptions{Timed: o.Timed > 0 || attributeTimed(w.n.Version(), p.Cluster, p.Attribute), TimedTimeout: o.Timed}
	path := client.AttributeAt(p.Endpoint, p.Cluster, p.Attribute)
	statuses, err := w.n.Write(unheld(ctx), []client.WriteRequest{{Path: path, Value: enc, DataVersion: o.DataVersion}}, opts)
	if len(statuses) > 0 {
		// A list not ACL or Extension is written as REPLACE-ALL and one append
		// per element, each with its status (go-fabric
		// client/interaction/write.go:259-275 at v0.22.2): the answer is the
		// first that failed, not the REPLACE-ALL's.
		st := statuses[0]
		if i := slices.IndexFunc(statuses, func(s client.WriteStatus) bool { return s.Status != 0 }); i >= 0 {
			st = statuses[i]
		}
		return fabricui.WriteStatus{Status: uint8(st.Status), ClusterStatus: st.ClusterStatus}, nil
	}
	if se, ok := errors.AsType[*client.StatusError](err); ok {
		return fabricui.WriteStatus{Status: uint8(se.Status), ClusterStatus: se.ClusterStatus}, nil
	}
	if err != nil {
		return fabricui.WriteStatus{}, w.error(ctx, err)
	}
	return fabricui.WriteStatus{}, fmt.Errorf("%w: the node answered the write with no status", fabricui.ErrNodeFailed)
}

// attributeTimed reports an attribute whose write must be timed by its
// definition's access ("T").
func attributeTimed(version *schema.VersionProfile, cluster datatype.ClusterID, attr datatype.AttributeID) bool {
	a := modelAttribute(version, cluster, attr)
	return a != nil && a.Access.Timed
}

// commandTimed reports a command whose invoke must be timed.
func commandTimed(version *schema.VersionProfile, cluster datatype.ClusterID, cmd datatype.CommandID) bool {
	c := modelCommand(version, cluster, cmd, spec.Request)
	return c != nil && c.Access.Timed
}

// Invoke invokes one command with its fields by name (client.EncodeJSON
// by the command's definition) — go-fabric-server's device_command
// (controllerapi/cmd_interact.go:344-400 at v0.3.2); the node's status is
// the answer, the response rendered by name. The fields travel as a
// spec.CustomRequest, which names its cluster and command (go-fabric
// cluster/spec/codec.go CustomRequest); nil fields are the empty structure.
func (w *node) Invoke(ctx context.Context, p fabricui.CommandPath, payload json.RawMessage, timed time.Duration) (fabricui.InvokeResult, error) {
	version := w.n.Version()
	field := client.CommandField(version, p.Cluster, p.Command)
	var fields client.Encodable
	if t := bytes.TrimSpace(payload); field.Typed() || (len(t) > 0 && string(t) != "null") {
		e, err := client.EncodeJSON(field, payload)
		if err != nil {
			return fabricui.InvokeResult{}, w.error(ctx, err)
		}
		fields = e
	}
	opts := client.InvokeOptions{Timed: timed > 0 || commandTimed(version, p.Cluster, p.Command), TimedTimeout: timed}
	req := spec.CustomRequest{Cluster: p.Cluster, Command: p.Command, Fields: fields}
	res, err := w.n.Invoke(unheld(ctx), p.Endpoint, req, opts)
	if se, ok := errors.AsType[*client.StatusError](err); ok {
		return fabricui.InvokeResult{Status: uint8(se.Status), ClusterStatus: se.ClusterStatus}, nil
	}
	if err != nil {
		return fabricui.InvokeResult{}, w.error(ctx, err)
	}
	out := fabricui.InvokeResult{Status: uint8(res.Status), ClusterStatus: res.ClusterStatus}
	if res.HasFields {
		out.HasResponse, out.Command = true, res.Command
		raw, err := client.DecodeJSON(client.ResponseField(version, p.Cluster, res.Command), res.Fields, client.NameBased)
		if err == nil {
			out.Response = raw
		}
	}
	return out, nil
}

// OpenCommissioningWindow opens an enhanced window — client.Node.OpenCommissioningWindow,
// as go-fabric-server's open_commissioning_window (controllerapi/cmd_node.go:303-334 at v0.3.2).
func (w *node) OpenCommissioningWindow(ctx context.Context, timeout time.Duration) (fabricui.WindowInfo, error) {
	cw, err := w.n.OpenCommissioningWindow(unheld(ctx), timeout, client.WindowOptions{})
	if err != nil {
		return fabricui.WindowInfo{}, w.error(ctx, err)
	}
	return fabricui.WindowInfo{
		ManualCode: cw.ManualCode, QRCode: cw.QRCode, Passcode: cw.Passcode, Discriminator: cw.Discriminator,
		VendorID: cw.VendorID, ProductID: cw.ProductID, Timeout: cw.Timeout,
	}, nil
}

func (w *node) RevokeCommissioningWindow(ctx context.Context) error {
	_, err := w.n.RevokeCommissioningWindow(unheld(ctx))
	return w.error(ctx, err)
}

// Interview reads the whole node again without data version filters —
// go-fabric-server's interview_node (controllerapi/cmd_node.go:99-124 at v0.3.2).
func (w *node) Interview(ctx context.Context) error {
	req := client.ReadRequest{IncludeKnownVersions: true}
	req.Attributes = []client.AttributePath{{}}
	if _, err := w.n.Read(unheld(ctx), req); err != nil {
		return w.error(ctx, err)
	}
	w.s.publish(context.WithoutCancel(ctx), fabricui.ControllerEvent{Type: fabricui.EventNodeUpdated, Node: w.id})
	return nil
}

// pingTimeout bounds a ping, as go-fabric-server's ping_node bounds each
// attempt (controllerapi/cmd_node.go:192 at e8bcd86): the session read of the
// fallback, or the whole round of per-address probes.
const pingTimeout = 10 * time.Second

// pingParallel bounds how many addresses of one node are probed at once.
const pingParallel = 4

// Ping probes every address of the node's record on its own with
// client.Node.PingAddress (go-fabric controller/client/ping.go at 8feaa508,
// issue #398): one empty read over the node's held session sent to that
// address, measured on the node's clock; nothing migrates, and a silent
// address is an outcome, not an error (PerAddress true). The result is
// reachable when one address answered, with the fastest round trip.
//
// A node without addresses or without a session to probe on
// (client.ErrNoSession, ErrNotCommissioned, ErrClosed) keeps the single
// outcome: a read of BasicInformation DataModelRevision (0x0028/0x0000)
// through the session without data version filters — go-fabric-server's
// ping_node (controllerapi/cmd_node.go:167-204 at e8bcd86), one attempt —
// standing for every address (PerAddress false). The end of the request's
// ctx is its error.
func (w *node) Ping(ctx context.Context) (fabricui.PingResult, error) {
	rec := w.n.Record().Addresses
	addrs := make([]netip.AddrPort, 0, len(rec))
	for _, a := range rec {
		addrs = append(addrs, netip.AddrPortFrom(a.IP, a.Port))
	}
	rctx, cancel := context.WithTimeout(ctx, pingTimeout)
	defer cancel()
	if res, ok := pingAddresses(rctx, addrs, w.n.PingAddress); ok {
		if err := ctx.Err(); err != nil {
			return fabricui.PingResult{}, err
		}
		return res, nil
	}
	return w.pingSession(rctx)
}

// pingAddresses probes each address with ping, at most pingParallel at
// once, and keeps the record's order. It reports false when no address is
// known or a probe failed for the node rather than for its address — no
// session to probe on, a node not commissioned or closed — so the caller
// falls back to the session read.
func pingAddresses(ctx context.Context, addrs []netip.AddrPort, ping func(context.Context, netip.AddrPort) (time.Duration, error)) (fabricui.PingResult, bool) {
	if len(addrs) == 0 {
		return fabricui.PingResult{}, false
	}
	type outcome struct {
		rtt time.Duration
		err error
	}
	outs := make([]outcome, len(addrs))
	sem := make(chan struct{}, pingParallel)
	var wg sync.WaitGroup
	for i, a := range addrs {
		wg.Go(func() {
			sem <- struct{}{}
			defer func() { <-sem }()
			rtt, err := ping(ctx, a)
			outs[i] = outcome{rtt, err}
		})
	}
	wg.Wait()
	res := fabricui.PingResult{PerAddress: true, Addresses: make([]fabricui.PingAddress, 0, len(addrs))}
	for i, addr := range addrs {
		o := outs[i]
		if errors.Is(o.err, client.ErrNoSession) || errors.Is(o.err, client.ErrNotCommissioned) || errors.Is(o.err, client.ErrClosed) {
			return fabricui.PingResult{}, false
		}
		pa := fabricui.PingAddress{Address: addr.String()}
		if o.err != nil {
			pa.Error = o.err.Error()
		} else {
			pa.Reachable, pa.RTT = true, o.rtt
			if !res.Reachable || o.rtt < res.RTT {
				res.Reachable, res.RTT = true, o.rtt
			}
		}
		res.Addresses = append(res.Addresses, pa)
	}
	if !res.Reachable {
		res.Error = fmt.Sprintf("none of the node's %d addresses answered", len(addrs))
	}
	return res, true
}

// pingSession is the single-outcome ping: one read through the node's
// session stands for every address the record lists.
func (w *node) pingSession(ctx context.Context) (fabricui.PingResult, error) {
	req := client.ReadRequest{IncludeKnownVersions: true}
	req.Attributes = []client.AttributePath{client.AttributeAt(0, basicinformation.ClusterID, basicinformation.AttrDataModelRevision)}
	start := time.Now()
	_, err := w.n.Read(unheld(ctx), req)
	rtt := time.Since(start)
	// An answer is reachable, a status in place of the value included, as
	// ping_node counts it (cmd_node.go:193-195 at e8bcd86: err == nil).
	res := fabricui.PingResult{Addresses: []fabricui.PingAddress{}}
	if err != nil {
		res.Error = err.Error()
	} else {
		res.Reachable, res.RTT = true, rtt
	}
	for _, a := range w.Record().Addresses {
		pa := fabricui.PingAddress{Address: a, Reachable: res.Reachable, RTT: res.RTT}
		if err != nil {
			pa.Error = res.Error
		}
		res.Addresses = append(res.Addresses, pa)
	}
	return res, nil
}

func (w *node) Enable(ctx context.Context) error  { return w.error(ctx, w.n.Enable(ctx)) }
func (w *node) Disable(ctx context.Context) error { return w.error(ctx, w.n.Disable(ctx)) }

// KeepCommissioned is client.Registry.KeepCommissioned and the start the
// registry left out. A start that fails is logged: the decommissioning is
// taken back, and the node reconnects as any other.
func (w *node) KeepCommissioned(ctx context.Context) error {
	if !w.n.DecommissionUnfinished() {
		return fmt.Errorf("%w: the node's decommissioning was not interrupted", fabricui.ErrConflict)
	}
	reg := w.s.ctrl.Registry()
	if reg == nil {
		return fabricui.ErrNodeNotFound
	}
	if err := registryError(reg.KeepCommissioned(ctx, w.n)); err != nil {
		return err
	}
	if w.n.Disabled() {
		return nil
	}
	if err := w.n.Start(ctx); err != nil {
		w.s.log.Warn("fabricui.keep.start_failed", slog.String("node", w.n.ID()), slog.String("error", err.Error()))
	}
	return nil
}

func (w *node) SetAutoSubscribe(ctx context.Context, on bool) error {
	return w.error(ctx, w.n.SetAutoSubscribe(ctx, on))
}

// AutoSubscribe is the node's auto-subscribe setting (client.Node.
// AutoSubscribe), not the live subscription.
func (w *node) AutoSubscribe() bool { return w.n.AutoSubscribe() }

// ICD is the node's ICD state — go-fabric-server's get_icd_state
// (controllerapi/cmd_icd.go:47-74 at v0.3.2): a node without ICD
// Management is not supported; the operating mode is the image's.
func (w *node) ICD() (fabricui.ICDState, bool) {
	ep := w.n.Endpoint(0)
	if ep == nil || ep.Cluster(icdmanagement.ClusterID) == nil {
		return fabricui.ICDState{}, false
	}
	c := w.n.ICD()
	if c == nil {
		return fabricui.ICDState{}, true
	}
	st := fabricui.ICDState{LITSupported: c.PeerSupportsLIT(), Registered: c.Registered(), Awake: c.Awake(), Available: c.Available()}
	var mode uint8
	if w.imageValue(icdmanagement.ClusterID, icdmanagement.AttrOperatingMode, &mode) {
		st.OperatingMode = "sit"
		if mode == 1 {
			st.OperatingMode = "lit"
		}
	}
	if t, ok := c.NextExpectedCheckIn(); ok {
		st.NextCheckIn = t
	}
	if t, ok := c.LastCheckInAt(); ok {
		st.LastCheckIn = t
	}
	return st, true
}

// RegisterICD registers us as the node's check-in client
// (client.ICDClient.Register; go-fabric-server's register_icd,
// controllerapi/cmd_icd.go:121-150 at v0.3.2).
func (w *node) RegisterICD(ctx context.Context, allowMultiAdmin bool) error {
	c := w.n.ICD()
	if c == nil {
		return fmt.Errorf("%w: the node has no ICD client", fabricui.ErrInvalidArgument)
	}
	return w.error(ctx, c.Register(ctx, client.ICDRegisterOptions{AllowMultiAdmin: allowMultiAdmin}))
}

// UnregisterICD unregisters us, or with force forgets the registration
// without the node (client.ICDClient.Unregister / Forget; unregister_icd,
// controllerapi/cmd_icd.go:153-180 at v0.3.2).
func (w *node) UnregisterICD(ctx context.Context, force bool) error {
	c := w.n.ICD()
	if c == nil {
		return fmt.Errorf("%w: the node has no ICD client", fabricui.ErrInvalidArgument)
	}
	if force {
		return w.error(ctx, c.Forget(ctx))
	}
	return w.error(ctx, c.Unregister(ctx))
}

// epochMS is an event's epoch timestamp as the port carries it; nil without
// one, and nil for a value above the int64 range, which the node sent but no
// time is (go-fabric hands the wire value over unchecked; a cast would make it
// negative).
func epochMS(ts *uint64) *int64 {
	if ts == nil || *ts > math.MaxInt64 {
		return nil
	}
	ms := int64(*ts)
	return &ms
}
